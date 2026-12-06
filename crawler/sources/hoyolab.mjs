// HoYoLAB community posts (official accounts). For Petit Planet this is the main source: event and
// Starsea Call posts carry their dates in the text. For every game the posts are also kept as
// articles for the AI extraction step.
import { http, htmlToText, findRange, isoVN, uniq } from '../lib/util.mjs';

const GID = { gi: 2, zzz: 8, pp: 10 };
const LANG = { gi: 'en-us', zzz: 'en-us', pp: 'vi-vn' }; // Petit Planet is read from the official Vietnamese posts
const hdr = game => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': LANG[game] || 'en-us', 'x-rpc-show-translated': 'false' });
const API = 'https://bbs-api-os.hoyolab.com/community/post/wapi/';

export async function crawlHoyolab(game, { seen = new Set(), max = 20 } = {}) {
  const posts = [];
  for (const type of [1, 2, 3]) {
    const r = await http(`${API}getNewsList?gids=${GID[game]}&page_size=15&type=${type}`, { headers: hdr(game) });
    if (r.retcode !== 0) throw new Error(`getNewsList retcode ${r.retcode}`);
    for (const x of r.data?.list || []) posts.push({ type, id: String(x.post.post_id), title: x.post.subject, created: new Date(x.post.created_at * 1000), cover: x.cover_list?.[0]?.url || x.image_list?.[0]?.url || '' });
  }
  // full text only for posts not processed before, newest first
  // Petit Planet schedule posts are read on every run; other posts only once
  const CALL = /Starsea Call|Gọi Thuyền Biển Sao/i, EVENT = /Event Details|Seasonal Creation Event|Chi Tiết Sự Kiện|Giới Thiệu Sự Kiện|Sự Kiện Sáng Tạo/i;
  const sched = p => game === 'pp' && (CALL.test(p.title) || EVENT.test(p.title));
  const fresh = posts.filter(p => sched(p) || !seen.has(p.id)).sort((a, b) => b.created - a.created).slice(0, max + posts.filter(sched).length);
  for (const p of fresh) {
    try {
      const post = (await http(`${API}getPostFull?post_id=${p.id}`, { headers: hdr(game) })).data?.post?.post || {};
      p.text = htmlToText(post.content);
      // newer posts keep their text in structured_content (Quill delta); content is just a language tag
      if (p.text.length < 40 && post.structured_content) {
        try { p.text = JSON.parse(post.structured_content).map(op => typeof op.insert === 'string' ? op.insert : '\n').join('').replace(/\n{3,}/g, '\n\n').trim(); } catch {}
      }
    }
    catch (e) { p.error = e.message; }
  }
  const items = [];
  if (game === 'pp') {
    for (const p of posts.filter(p => p.text)) {
      const isCall = CALL.test(p.title), isEvent = !isCall && EVENT.test(p.title);
      if (!isCall && !isEvent) continue;
      const r = findRange(p.text);
      if (!r || !r.start || !r.end || !(r.start < r.end)) { console.log(`[pp] không đọc được thời gian: ${p.title}\n  ${(p.text.match(/[^\n]*(?:Duration|Time|until|20\d\d)[^\n]*/gi) || []).slice(0, 3).join('\n  ').slice(0, 500)}`); continue; }
      const base = { id: `pp-post-${p.id}`, game: 'pp', start: isoVN(r.start), end: isoVN(r.end), src: 'official', url: `https://www.hoyolab.com/article/${p.id}`, img: p.cover };
      if (isCall) {
        // '"Gọi Thuyền Biển Sao" ra mắt hạn giờ: Bộ Trang Phục Ngôi Sao Tìm Mộng và Ngân Hà Tìm Mộng!'
        // 'Limited-Time Starsea Call: The Cloud Waltz and Unfallen Rain outfits are now available…'
        const part = (p.title.match(/hạn giờ:\s*(?:Bộ Trang Phục|Bộ Nội Thất|Nội thất chủ đề|Trang phục|Nội thất)?\s*(.+?)[!.]*$/i) || p.title.match(/Starsea Call:?\s*(?:The )?(.+?)\s+(?:outfits?|furniture|themed)/i) || [])[1] || '';
        const names = uniq(part.split(/\s*,\s*|\s+(?:and|và)\s+/i).map(s => s.replace(/^the\s+/i, '').trim()));
        const furniture = /furniture|nội thất/i.test(p.title);
        items.push({ ...base, kind: 'banner', bannerType: furniture ? 'furniture' : 'outfit', title: `Gọi Thuyền Biển Sao: ${names.join(' & ') || p.title}`, featured: names });
      } else {
        items.push({ ...base, kind: 'event', title: p.title.replace(/["“”]/g, '').replace(/\s*Event Details$/i, '').replace(/^(Chi Tiết|Giới Thiệu) Sự Kiện\s*/i, '').split(/\s*[|:]\s*(?=[A-ZĐÀ-Ỹ])/)[0].trim() });
      }
    }
  }
  const articles = posts.filter(p => p.text).map(p => ({ id: `${game}-post-${p.id}`, title: p.title, text: p.text, img: p.cover, url: `https://www.hoyolab.com/article/${p.id}`, date: p.created.toISOString() }));
  const covers = posts.filter(p => p.cover).map(p => ({ title: p.title, cover: p.cover, created: p.created.toISOString() }));
  return { items, articles, covers, seenIds: posts.filter(p => p.text || seen.has(p.id)).map(p => p.id), note: `${posts.length} bài, đọc mới ${fresh.length}` };
}
