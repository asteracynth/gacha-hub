// HoYoLAB community posts (official accounts). For Petit Planet this is the main source: event and
// Starsea Call posts carry their dates in the text. For every game the posts are also kept as
// articles for the AI extraction step.
import { http, htmlToText, findRange, isoVN, uniq } from '../lib/util.mjs';
import { classifyNews, NEWS_MAX_AGE_DAYS } from './news.mjs';
import { parseProfileCard, pickCardImage } from '../lib/profile-card.mjs';

const GID = { gi: 2, zzz: 8, hsr: 6, pp: 10 };
const hdr = (lang = 'en-us') => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': lang, 'x-rpc-show-translated': 'false' });
const API = 'https://bbs-api-os.hoyolab.com/community/post/wapi/';
// livestream summary posts, official title patterns:
// - ZZZ: "Version 3.4 … Special Program | Intel Report"
// - GI:  "Version 7.3 Special Program Overview (…)" or "Special Program Overview "…" | Genshin Impact Version 7.3"
// - HSR: "A Brief on the Version 4.8 Special Program" or "Version 5.0 Special Program Recap/Overview/Summary"
export const SUMMARIES = {
  zzz: /^(Zenless Zone Zero )?Version \d+\.\d+.*Special Program \| Intel Report\s*$/i,
  gi: /^(?=.*\bVersion \d+\.\d+)(?=.*Special Program Overview).*$/i,
  hsr: /^(?=.*\bVersion \d+\.\d+)(?=.*Special Program)(?=.*\b(?:Brief|Recap|Overview|Summary)\b).*$/i
};
export const SEARCH = {
  zzz: 'Intel Report',
  gi: 'Special Program Overview',
  hsr: 'Brief on the Version'
};
// Exclude wallpaper, giveaway, sticker, download, merch, etc. posts that merely reference an Event Calendar
const CALENDAR_EXCLUDE = /\b(wallpapers?|backgrounds?|lockscreens?|screensavers?|stickers?|emojis?|avatars?|frames?|badges?|widgets?|themes?|ringtones?|printables?|downloads?|downloadable|giveaways?|raffles?|contests?|fan\s*arts?|cosplays?|merch(?:andise)?|soundtracks?|ost)\b|hình nền|ảnh nền|tải về|quà tải/i;
export const isCalendarPost = title => /\bEvent Calendar\b/i.test(String(title || '')) && !CALENDAR_EXCLUDE.test(String(title || ''));

const LANG_TAG_RE = /^[a-z]{2}(?:-[a-z]{2,4})?$/i;
const isTrivialContent = s => !s || LANG_TAG_RE.test(s);

export function deltaText(raw) {
  if (!raw) return '';
  try {
    const ops = Array.isArray(raw) ? raw : JSON.parse(raw);
    if (!Array.isArray(ops)) return '';
    return ops
      .map(op => typeof op?.insert === 'string' ? op.insert : '\n')
      .join('')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  } catch {
    return '';
  }
}

// Extracts readable post text, always using `structured_content` when `content` is empty or just a language tag (e.g. "en-us").
export function extractPostText(post, { minLen = 0 } = {}) {
  if (!post || typeof post !== 'object') return '';
  const rawContent = typeof post.content === 'string' ? post.content.trim() : '';
  const contentText = rawContent && !/^\s*[\[{]/.test(rawContent) ? htmlToText(rawContent).trim() : '';
  const structured = post.structured_content ? deltaText(post.structured_content) : '';
  const descText = typeof post.desc === 'string' ? htmlToText(post.desc).trim() : '';
  let best = '';
  if (isTrivialContent(contentText)) {
    best = structured || (!isTrivialContent(descText) ? descText : '');
  } else if (structured && contentText.length < 40 && structured.length > contentText.length) {
    best = structured;
  } else {
    best = contentText;
  }
  if (!best && !isTrivialContent(descText)) best = descText;
  return best.length >= minLen ? best : '';
}

// retryText: seen posts whose full text must be read once more (ids; e.g. an earlier AI pass found no name in a short text)
export async function crawlHoyolab(game, { seen = new Set(), summarized = null, recognized = null, retryText = null, max = 20, now = Date.now(), fetchJson = http } = {}) {
  const posts = [];
  const listDesc = x => extractPostText(x?.post, { minLen: 25 });
  for (const type of [1, 2, 3]) {
    const r = await fetchJson(`${API}getNewsList?gids=${GID[game]}&page_size=40&type=${type}`, { headers: hdr() });
    if (r.retcode !== 0) throw new Error(`getNewsList retcode ${r.retcode}`);
    for (const x of r.data?.list || []) posts.push({ type, id: String(x.post.post_id), title: x.post.subject, desc: listDesc(x), created: new Date(x.post.created_at * 1000), cover: x.cover_list?.[0]?.url || x.image_list?.[0]?.url || '' });
  }
  // full text for unseen posts newest first; seen posts without desc that are not yet recognized or
  // summarized share the remaining `max` request budget (Petit Planet schedule posts are always read)
  const CALL = /Starsea Call|Gọi Thuyền Biển Sao/i, EVENT = /Event Details|Seasonal Creation Event|Chi Tiết Sự Kiện|Giới Thiệu Sự Kiện|Sự Kiện Sáng Tạo/i;
  const sched = p => game === 'pp' && (CALL.test(p.title) || EVENT.test(p.title));
  const schedPosts = posts.filter(sched);
  const unseen = posts.filter(p => !sched(p) && !seen.has(p.id)).sort((a, b) => b.created - a.created).slice(0, max);
  const nowMs = now instanceof Date ? +now : +now;
  const cutoffMs = nowMs - NEWS_MAX_AGE_DAYS * 864e5;
  const remainingBudget = Math.max(0, max - unseen.length);
  const backfillBudget = Math.min(remainingBudget, 12);
  const isRecognized = p => recognized ? (recognized.has(p.id) || recognized.has(`${game}-post-${p.id}`)) : false;
  const needsTextBackfill = backfillBudget > 0
    ? (() => {
        const cands = posts.filter(p =>
          !sched(p) &&
          seen.has(p.id) &&
          (!p.desc || (retryText && retryText.has(p.id))) &&
          +p.created >= cutoffMs &&
          classifyNews({ title: p.title }).keep
        );
        const priority = p => {
          if (retryText && retryText.has(p.id)) return 3;
          const unrec = !isRecognized(p) && /[|:•·]/.test(p.title);
          const unsumm = summarized ? !summarized.has(`${game}-post-${p.id}`) : false;
          if (unrec) return 2;
          if (unsumm || !isRecognized(p)) return 1;
          return 0;
        };
        const pick = [];
        const pickedIds = new Set();
        for (const p of cands
          .filter(p => priority(p) > 0)
          .sort((a, b) => priority(b) - priority(a) || (b.created - a.created))) {
          if (pickedIds.has(p.id)) continue;
          pickedIds.add(p.id);
          pick.push(p);
          if (pick.length >= backfillBudget) break;
        }
        return pick;
      })()
    : [];
  const fresh = [...schedPosts, ...unseen, ...needsTextBackfill];
  for (const p of fresh) {
    try {
      const full = (await fetchJson(`${API}getPostFull?post_id=${p.id}`, { headers: hdr() })).data?.post || {};
      p.text = extractPostText(full.post || {});
      p.images = full.image_list || [];
    }
    catch (e) { p.error = e.message; }
  }
  // official Vietnamese twin of each post (posted at the same moment), used for names
  const vi = [];
  for (const type of [1, 2, 3]) {
    try { const r = await fetchJson(`${API}getNewsList?gids=${GID[game]}&page_size=40&type=${type}`, { headers: hdr('vi-vn') }); for (const x of r.data?.list || []) vi.push({ type, id: String(x.post.post_id), title: x.post.subject, created: new Date(x.post.created_at * 1000), cover: x.cover_list?.[0]?.url || x.image_list?.[0]?.url || '' }); } catch {}
  }
  const twin = p => vi.filter(v => v.type === p.type && Math.abs(v.created - p.created) < 180e3).sort((a, b) => Math.abs(a.created - p.created) - Math.abs(b.created - p.created))[0];
  // character reveal posts with a profile card: the near-square card picture, the Vietnamese post's one preferred
  for (const p of game === 'gi' ? fresh : []) {
    if (!p.text || !parseProfileCard(p.text)) continue;
    const t = twin(p);
    let viCard = null;
    if (t?.id) try { viCard = pickCardImage((await fetchJson(`${API}getPostFull?post_id=${t.id}`, { headers: hdr('vi-vn') })).data?.post?.image_list); } catch {}
    p.cardImg = viCard || pickCardImage(p.images) || undefined;
  }
  const items = [];
  if (game === 'pp') {
    for (const p of posts.filter(p => p.text)) {
      const isCall = CALL.test(p.title), isEvent = !isCall && EVENT.test(p.title);
      if (!isCall && !isEvent) continue;
      const vt = twin(p)?.title || '';
      const r = findRange(p.text);
      if (!r || !r.start || !r.end || !(r.start < r.end)) { console.log(`[pp] không đọc được thời gian: ${p.title}\n  ${(p.text.match(/[^\n]*(?:Duration|Time|until|20\d\d)[^\n]*/gi) || []).slice(0, 3).join('\n  ').slice(0, 500)}`); continue; }
      const base = { id: `pp-post-${p.id}`, game: 'pp', start: isoVN(r.start), end: isoVN(r.end), src: 'official', url: `https://www.hoyolab.com/article/${p.id}`, img: p.cover };
      if (isCall) {
        // '"Gọi Thuyền Biển Sao" ra mắt hạn giờ: Bộ Trang Phục Ngôi Sao Tìm Mộng và Ngân Hà Tìm Mộng!'
        // 'Limited-Time Starsea Call: The Cloud Waltz and Unfallen Rain outfits are now available…'
        const part = (vt.match(/hạn giờ:\s*(?:Bộ Trang Phục|Bộ Nội Thất|Nội thất chủ đề|Trang phục|Nội thất)?\s*(.+?)[!.]*$/i) || p.title.match(/Starsea Call:?\s*(?:The )?(.+?)\s+(?:outfits?|furniture|themed)/i) || [])[1] || '';
        const names = uniq(part.split(/\s*,\s*|\s+(?:and|và)\s+/i).map(s => s.replace(/^the\s+/i, '').trim()));
        const furniture = /furniture|nội thất/i.test(p.title);
        items.push({ ...base, kind: 'banner', bannerType: furniture ? 'furniture' : 'outfit', title: `Gọi Thuyền Biển Sao: ${names.join(' & ') || p.title}`, titleEn: p.title, featured: names });
      } else {
        items.push({ ...base, kind: 'event', titleEn: p.title, title: (vt || p.title).replace(/["“”]/g, '').replace(/\s*Event Details$/i, '').replace(/^(Chi Tiết|Giới Thiệu) Sự Kiện\s*/i, '').split(/\s*[|:]\s*(?=[A-ZĐÀ-Ỹ])/)[0].trim() });
      }
    }
  }
  const articles = posts.map(p => {
    const t = twin(p);
    return { id: `${game}-post-${p.id}`, game, title: p.title, viTitle: t?.title || '', text: p.text || p.desc || '', img: t?.cover || p.cover, ...(p.cardImg ? { cardImg: p.cardImg } : {}), url: `https://www.hoyolab.com/article/${p.id}`, date: p.created.toISOString(), source: 'HoYoLAB' };
  });
  // Vietnamese covers first: art for versions that have no update notice yet
  // official livestream time: "Version 7.3 Special Program Preview … on 12/04/2026 at 07:00 AM (UTC-5)"
  const livestreams = [];
  for (const p of posts.filter(p => /Special Program/i.test(p.title) && /Version \d+\.\d+/i.test(p.title)).slice(0, 2)) {
    try {
      let t = p.text || '';
      if (t.length < 40) {
        const post = (await fetchJson(`${API}getPostFull?post_id=${p.id}`, { headers: hdr() })).data?.post?.post || {};
        t = extractPostText(post);
      }
      const m = t.match(/(\d{1,2})\/(\d{1,2})\/(\d{4}) at (\d{1,2}):(\d{2}) ?(AM|PM)? \(UTC([+-]\d{1,2})\)/i);
      if (!m) continue;
      let h = +m[4]; if (m[6]) { if (/PM/i.test(m[6]) && h < 12) h += 12; if (/AM/i.test(m[6]) && h === 12) h = 0; }
      const start = new Date(Date.UTC(+m[3], +m[1] - 1, +m[2], h, +m[5]) - (+m[7]) * 36e5);
      livestreams.push({ ver: p.title.match(/Version (\d+\.\d+)/i)[1], start, url: `https://www.hoyolab.com/article/${p.id}` });
    } catch (e) { console.log('livestream lỗi', p.title, e.message); }
  }
  // Star Rail: the livestream post is not in the news lists; found through search ("🕙 2026/10/30 19:30 (UTC+8)")
  if (game === 'hsr') try {
    const r = await fetchJson(`https://bbs-api-os.hoyolab.com/community/search/wapi/search/post?keyword=${encodeURIComponent('Special Program')}&size=10&gids=${GID[game]}`, { headers: hdr() });
    for (const x of (r.data?.list || []).slice(0, 6)) {
      if (x.user?.certification?.type !== 1) continue;
      const title = String(x.post.subject || '').replace(/<\/?hoyolab>/g, '').trim(), v = (title.match(/^Honkai: Star Rail Version (\d+\.\d+)\b.*Special Program\s*$/i) || [])[1];
      if (!v || livestreams.some(l => l.ver === v)) continue;
      const post = (await fetchJson(`${API}getPostFull?post_id=${x.post.post_id}`, { headers: hdr() })).data?.post?.post || {};
      const t = extractPostText(post);
      const m = t.match(/(\d{4})\/(\d{1,2})\/(\d{1,2}) (\d{1,2}):(\d{2}) \(UTC([+-]\d{1,2})\)/);
      if (m) livestreams.push({ ver: v, start: new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]) - (+m[6]) * 36e5), url: `https://www.hoyolab.com/article/${x.post.post_id}` });
    }
  } catch (e) { console.log('livestream HSR lỗi', e.message); }
  // version event calendars: the picture lists every event of the version with its dates and rewards
  const calendars = [];
  for (const p of posts.filter(p => isCalendarPost(p.title)).slice(0, 2)) {
    try {
      const full = (await fetchJson(`${API}getPostFull?post_id=${p.id}`, { headers: hdr() })).data?.post || {};
      const html = String(full.post?.content || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
      const imgs = [...new Set([...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]).concat((full.image_list || []).map(i => i.url)).filter(u => /^https:/.test(u)))];
      // the calendar itself is the large landscape picture; skip small icons
      const big = (full.image_list || []).filter(i => +i.width >= 1200).map(i => i.url);
      calendars.push({ id: p.id, title: p.title, ver: (p.title.match(/\d+\.\d+/) || [])[0], created: p.created, images: big.length ? big : imgs.slice(0, 2), url: `https://www.hoyolab.com/article/${p.id}` });
    } catch (e) { console.log('lịch phiên bản lỗi', p.title, e.message); }
  }
  // livestream summaries ("Special Program | Intel Report", "A Brief on the Version … Special Program"):
  // every banner of the version with its period. The Vietnamese pictures are used (same post id, Vietnamese content).
  const summaries = [];
  // they may not be in the news lists: found through HoYoLAB search + posts list, official title pattern only
  const found = [], SUMMARY = SUMMARIES[game];
  if (SEARCH[game]) try {
    const r = await fetchJson(`https://bbs-api-os.hoyolab.com/community/search/wapi/search/post?keyword=${encodeURIComponent(SEARCH[game])}&size=10&gids=${GID[game]}`, { headers: hdr() });
    // search also returns players' posts: only an official account (certification type 1) is read
    for (const x of r.data?.list || []) { const title = String(x.post.subject || '').replace(/<\/?hoyolab>/g, '').trim(); if (x.user?.certification?.type === 1 && SUMMARY && SUMMARY.test(title)) found.push({ id: String(x.post.post_id), title, created: new Date(x.post.created_at * 1000) }); }
  } catch (e) { console.log('tìm bài tổng quan lỗi', e.message); }
  const summaryById = new Map();
  for (const p of [...found, ...posts.filter(p => SUMMARY && SUMMARY.test(p.title))]) {
    if (!summaryById.has(p.id)) summaryById.set(p.id, p);
  }
  for (const p of [...summaryById.values()].sort((a, b) => b.created - a.created).slice(0, 1)) {
    try {
      const full = (await fetchJson(`${API}getPostFull?post_id=${p.id}`, { headers: hdr('vi-vn') })).data?.post || {};
      const images = (full.image_list || []).filter(i => +i.width >= 600).map(i => i.url);
      if (images.length) summaries.push({ id: p.id, title: p.title, ver: (p.title.match(/\d+\.\d+/) || [])[0], created: p.created, images, url: `https://www.hoyolab.com/article/${p.id}` });
    } catch (e) { console.log('tổng quan livestream lỗi', p.title, e.message); }
  }
  const covers = [...posts.filter(p => p.cover).map(p => { const t = twin(p); return { title: p.title, cover: t?.cover || p.cover, created: p.created.toISOString() }; })];
  // official Vietnamese post titles: version names in Vietnamese before the in-game notice is out
  const textRetried = needsTextBackfill.filter(p => retryText && retryText.has(p.id) && !p.error).map(p => p.id);
  const readIds = schedPosts.filter(p => p.text && !p.error).map(p => `${game}-post-${p.id}`);
  return { items, readIds, articles, covers, calendars, livestreams, summaries, viTitles: vi.map(v => v.title), seenIds: posts.filter(p => p.text || seen.has(p.id)).map(p => p.id), textRetried, note: `${posts.length} bài, đọc mới ${fresh.length}` };
}
