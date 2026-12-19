// Curated gacha news: selects noteworthy posts from already-crawled articles,
// assigns fixed tags, deduplicates, truncates fallback summaries cleanly, and merges by crawl schedule.
import { isoVN } from '../lib/util.mjs';
import {
  detectOfficialCharacterArticles,
  extractGenericSeriesCandidate,
  hasCharacterTextSignal,
  stripLeadingBracketTags
} from './upcoming.mjs';

export const NEWS_GAMES = ['gi', 'zzz', 'hsr', 'ww', 'idv', 'pp', 'tft'];
export const NEWS_TAGS = ['update', 'character', 'event', 'media', 'dev', 'news'];
export const NEWS_MAX_ITEMS = 60;
export const NEWS_MAX_AGE_DAYS = 30;
export const NEWS_SUMMARY_MAX_LEN = 200;

const GAME_SET = new Set(NEWS_GAMES);

// Noise & non-news announcements to exclude regardless of other keywords in the title.
const DROP_RE = new RegExp([
  // Giveaways, raffles, contests, community engagement, fan works, merch
  String.raw`\b(?:giveaways?|raffles?|sweepstakes?|lucky\s*draws?|contests?|fan\s*arts?|fan\s*creations?|cosplays?|submissions?|share\s*(?:&|and|to)\s*win|comment\s*(?:&|and|to)\s*win|prize\s*draws?|winners?\s*(?:list|announcement)|merch(?:andise)?|pop-?up\s*store|offline\s*event|cafe\s*collab|discussion\s*(?:event|post|topic)|topic\s*event|check-?in\s*(?:event|bonus|reward)|daily\s*check-?in|community\s*event|quiz\s*event|creator\s*(?:program|recruitment|contest)|hoyolab\s*(?:widget|tool|battle\s*chronicle|interactive\s*map))\b`,
  String.raw`tặng quà|rút thăm|bốc thăm|trúng thưởng|cuộc thi|sáng tạo cộng đồng|fanart|cosplay|chia sẻ nhận quà|bình luận nhận quà|công bố trúng giải|danh sách trúng thưởng|vật phẩm lưu niệm|cửa hàng pop-?up|thảo luận nhận|sự kiện thảo luận|điểm danh hằng ngày|tuyển dụng sáng tạo|sự kiện cộng đồng|minigame`,
  // Surveys & feedback forms
  String.raw`\b(?:surveys?|questionnaires?|feedback\s*(?:form|collection)|player\s*survey|satisfaction\s*survey)\b`,
  String.raw`khảo sát|phiếu khảo sát|bảng hỏi|đóng góp ý kiến`,
  // Maintenance, technical issues, bug fixes, compensation, bans, shop packs, FAQ
  String.raw`\b(?:maintenance|server\s*(?:downtime|maintenance)|known\s*issues?|issue\s*(?:fix|resolution|notice)|bug\s*fix(?:es)?|fix(?:es)?\s*(?:summary|notice|update)|hotfix(?:es)?|compensation|apology|apologize|network\s*(?:issue|error)|login\s*issue|crash\s*fix|fair\s*(?:play|use|gaming)|anti-?cheat|account\s*(?:security|ban|suspension)|violation\s*(?:notice|punishment)|phishing|scam|top-?up\s*(?:center|bonus)|supply\s*packs?|gift\s*packs?|battle\s*pass|nameless\s*honor|gnostic\s*hymn|new\s*eridu\s*city\s*fund|recommended\s*devices?|system\s*requirements?|privacy\s*policy|terms\s*of\s*service|resolution\s*regarding|faq)\b`,
  String.raw`bảo trì|lỗi kỹ thuật|sự cố|đã biết|sửa lỗi|khắc phục lỗi|bồi thường|đền bù|cảnh báo lừa đảo|chống gian lận|xử phạt|khóa tài khoản|cấu hình đề nghị|thiết bị đề nghị|trung tâm nạp|túi hỗ trợ|gói quà nạp|mở bán hạn giờ|vinh dự vô danh|nhật ký hành trình|câu hỏi thường gặp`,
  // Wallpapers, downloadables, stickers, avatars, icon packs
  String.raw`\b(?:wallpapers?|desktop\s*backgrounds?|phone\s*backgrounds?|mobile\s*backgrounds?|profile\s*(?:pictures?|frames?|backgrounds?)|lockscreens?|screensavers?|stickers?|emojis?|emoticons?|avatars?|avatar\s*frames?|badges?|widgets?|keyboard\s*themes?|phone\s*themes?|ringtones?|printables?|downloads?|downloadable|pre-?download|coloring\s*pages?|icon\s*pack)\b`,
  String.raw`hình nền|ảnh nền|ảnh đại diện|khung avatar|nhãn dán|sticker|biểu cảm|tải về|quà tải|nhạc chuông`,
  // Birthday greetings & fluff
  String.raw`\b(?:happy\s*birthday|birthday\s*(?:art|mail|illustration|celebration|message|post|greeting|wishes?))\b`,
  String.raw`chúc\s*mừng\s*sinh\s*nhật|sinh\s*nhật\s*(?:vui\s*vẻ|của)`
].join('|'), 'i');

// Ordered tag matchers: first match wins. Non-dropped posts that match no specific tag default to 'news'.
const TAG_RULES = [
  ['dev', new RegExp([
    String.raw`\b(?:dev(?:eloper)?s?\s*(?:discussion|notes?|talk|diary|insights?|log|letter|stream|radio|update|broadcast)|behind\s*the\s*scenes?|optimization\s*(?:preview|notes?|details?)|system\s*optimizations?|upcoming\s*optimizations?|producers?\s*letter|from\s*the\s*devs?|design\s*notes?|voice\s*of\s*the\s*galaxy)\b`,
    String.raw`nhật ký phát triển|ghi chú nhà phát triển|thảo luận của nhà phát triển|trò chuyện cùng nhà phát triển|tối ưu hóa hệ thống|cải thiện trải nghiệm|hậu trường phát triển|thư từ nhà phát triển|tâm thư nhà phát triển`
  ].join('|'), 'i')],
  ['media', new RegExp([
    String.raw`\b(?:pv|trailers?|teasers?|animated\s*shorts?|cutscenes?|cinematics?|mv|music\s*videos?|short\s*films?|character\s*demos?|collected\s*miscellany|keeping\s*up\s*with\s*star\s*rail|myriad\s*celestia|resonator\s*(?:combat\s*)?showcase|combat\s*showcase|combat\s*intel|agent\s*combat\s*intel)\b`,
    String.raw`\b(?:ep|demo)\s*[:|–—-]`,
    String.raw`phim ngắn|hoạt hình ngắn|video giới thiệu|trailer nhân vật|teaser nhân vật|trình diễn chiến đấu`
  ].join('|'), 'i')],
  ['event', new RegExp([
    String.raw`\b(?:event\s*(?:wish|warp|calendar|details|preview|overview|highlights|summary)|signal\s*search|(?:featured\s*)?(?:resonator\s*)?convene|starsea\s*call|(?:character|weapon|light\s*cone|w-?engine|limited|rerun)\s*(?:event\s*)?(?:banner|warp|wish|channel)|exclusive\s*channel|chronicled\s*wish|banner\s*(?:schedule|details|preview|overview|phase)|upcoming\s*events?|seasonal\s*(?:creation\s*)?event|limited-?time\s*event|new\s*events?|web\s*event)\b`,
    String.raw`bước nhảy sự kiện|cầu nguyện sự kiện|chỉnh kênh|gọi thuyền biển sao|kênh độc quyền|lịch sự kiện|chi tiết sự kiện|giới thiệu sự kiện|sự kiện mới|sự kiện hạn giờ|sự kiện mùa|sự kiện sáng tạo|sự kiện web`
  ].join('|'), 'i')],
  ['character', new RegExp([
    String.raw`\b(?:drip(?:\s*marketing)?|extraterrestrial\s*satellite\s*communication|agents?\s*(?:record|preview|profile|overview|introduction|reveal|showcase|spotlight|dossier|intel)|resonators?|characters?\s*(?:introduction|profile|preview|overview|details|reveal|teaser|showcase|spotlight|story|dossier|intel)|new\s*(?:characters?|agents?|resonators?|5-star|s-rank|champions?|survivors?|hunters?))\b`,
    String.raw`\bintroducing(?:\s*[:—–-]\s*|\s+)(?!(?:version|patch|set|season|update|event|mode|system|feature|map|region)\b)[a-zà-ỹ]`,
    String.raw`giới thiệu nhân vật|hồ sơ nhân vật|nhân vật mới|người đại diện mới|tình báo nhân vật|hé lộ nhân vật|ra mắt nhân vật|nhân vật\s*5\s*sao|người đại diện\s*cấp\s*s`
  ].join('|'), 'i')],
  ['update', new RegExp([
    String.raw`\b(?:special\s*program|livestreams?|live\s*stream|preview\s*program|patch\s*notes?|teamfight\s*tactics\s*patch\s*\d+\.\d+|patch\s*\d+\.\d+|version\s*\d+\.\d+|update\s*(?:details|overview|preview|highlights|summary|notes?|announcement|introduction)|new\s*version|set\s*\d+\s*(?:overview|preview|reveal|launch|update|mechanics)|season\s*\d+\s*(?:overview|preview|update|launch))\b`,
    String.raw`chương trình đặc biệt|phát sóng trực tiếp|livestream|cập nhật phiên bản|phiên bản\s*\d+\.\d+|chi tiết cập nhật|giới thiệu cập nhật|tổng quan cập nhật|mùa\s*\d+`
  ].join('|'), 'i')]
];

const CHAR_EPITHET_RE = /^[A-ZÀ-Ỹ][a-zà-ỹ'’-]{2,18}(?:\s+[A-ZÀ-Ỹ][a-zà-ỹ'’-]{2,18})?\s*(?::|—|–)\s*(?:The\s+)?[A-ZÀ-Ỹ][A-Za-zÀ-ỹ'’\s-]{2,40}$/;
const NON_CHAR_WORD_RE = new RegExp([
  String.raw`\b(?:Genshin|Honkai|Zenless|Wuthering|Identity|Petit|Teamfight|TFT|HoYoLAB|HoYoFair|Kuro|Riot|Version|Patch|Update|Event|Notice|Guide|Dev|Developer|Special|Season|Set|Livestream|Trailer|Teaser|Preview|Announcement|Roadmap|Collab|Anniversary|Concert|Tournament|Championship|Main|Story|Archon|Trailblaze|New|Upcoming|Limited|Official|Global|Closed|Open|Beta|Server|Client|Launcher|Summer|Winter|Spring|Autumn|Soundtrack|Album|Music|OST|World|Region|Area|Map|Mode|System|Feature|Gameplay|Combat|Quest|Mission|Chapter|Festival|Carnival|Expo|Report|Summary|Recap|Highlights|Notes|Letter|Diary|Chronicle|Archive|Collection|Series|Journey|Travel|Awards|Cup|League|Finals|Schedule|Calendar|PlayStation|Xbox|Steam|Mobile|Cloud)\b`,
  String.raw`(?<![A-Za-zÀ-ỹ])(?:Phiên\s+Bản|Cập\s+Nhật|Sự\s+Kiện|Thông\s+Báo|Hướng\s+Dẫn|Lịch\s+(?:Trình|Sự\s+Kiện)|Tổng\s+Quan|Chi\s+Tiết|Giới\s+Thiệu|Nhật\s+Ký|Ghi\s+Chú|Chương\s+Trình|Phát\s+Sóng|Kỷ\s+Niệm|Hợp\s+Tác|Giải\s+Đấu|Chế\s+Độ|Hệ\s+Thống|Nội\s+Dung)(?![A-Za-zÀ-ỹ])`
].join('|'), 'i');

function isCharacterEpithet(raw) {
  const s = stripLeadingBracketTags(raw);
  if (!s || !CHAR_EPITHET_RE.test(s)) return false;
  const [head, epithet = ''] = s.split(/\s*(?::|—|–)\s*/);
  if (NON_CHAR_WORD_RE.test(head)) return false;
  const words = epithet.trim().split(/\s+/);
  return words.length >= 2 && words.length <= 6;
}

export function normalizeNewsTitle(title) {
  return String(title || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isDroppedNewsTitle(title, viTitle = '') {
  const combined = [String(title || '').trim(), String(viTitle || '').trim()].filter(Boolean).join(' | ');
  return !combined || DROP_RE.test(combined);
}

export function classifyNews(article, { isOfficialCharacter = false } = {}) {
  const title = String(article?.title || '').trim();
  const viTitle = String(article?.viTitle || '').trim();
  const combined = [title, viTitle].filter(Boolean).join(' | ');
  if (!combined) return { keep: false, tag: null };
  if (DROP_RE.test(combined)) return { keep: false, tag: null };
  for (const [tag, re] of TAG_RULES) {
    if (re.test(combined)) return { keep: true, tag };
  }
  if (isOfficialCharacter || isCharacterEpithet(title) || isCharacterEpithet(viTitle)) {
    return { keep: true, tag: 'character' };
  }
  if (hasCharacterTextSignal(article) && extractGenericSeriesCandidate(title, viTitle)) {
    return { keep: true, tag: 'character' };
  }
  return { keep: true, tag: 'news' };
}

export const isNewsWorthy = (title, viTitle = '') => classifyNews({ title, viTitle }).keep;

export function excerptSummary(text, maxLen = NEWS_SUMMARY_MAX_LEN) {
  const clean = String(text || '')
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\[[^\]]{1,40}\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (!clean || maxLen <= 1) return '';
  if (clean.length <= maxLen) return clean;

  // Prefer cutting at a complete sentence boundary within maxLen (at least 45% of budget).
  const minSentence = Math.floor(maxLen * 0.45);
  let bestEnd = -1;
  for (const m of clean.matchAll(/[.!?…](?=\s|$)|。/g)) {
    const end = m.index + m[0].length;
    if (end <= maxLen) bestEnd = end;
    else break;
  }
  if (bestEnd >= minSentence) return clean.slice(0, bestEnd).trim();

  // Otherwise cut cleanly at a word boundary, leaving 1 char for '…'.
  const limit = maxLen - 1;
  let cut = clean.slice(0, limit);
  if (clean.length > limit && !/\s/.test(clean[limit])) {
    const sp = cut.lastIndexOf(' ');
    if (sp > 0) cut = cut.slice(0, sp);
  }
  cut = cut.replace(/[,;:\-–—\s]+$/, '').trim();
  return cut ? cut + '…' : '';
}

const isHttpUrl = u => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u.trim());

export function pickNews(articles, {
  now = new Date(),
  maxAgeDays = NEWS_MAX_AGE_DAYS,
  maxItems = NEWS_MAX_ITEMS,
  maxSummaryLen = NEWS_SUMMARY_MAX_LEN,
  corroborated = null,
  items = [],
  characterArticleIds = null
} = {}) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = +nowDate;
  const cutoffMs = nowMs - maxAgeDays * 864e5;
  const maxFutureMs = nowMs + 2 * 864e5;

  // Reuse shared official character detector so cluster/corroborated/text-signal posts get tag 'character'.
  const charDet = detectOfficialCharacterArticles(articles, {
    now: nowDate,
    maxAgeDays: Math.max(maxAgeDays, 90),
    corroborated,
    items
  });
  const charIds = new Set(charDet.articleIds);
  if (characterArticleIds) {
    for (const id of characterArticleIds) if (id) charIds.add(String(id).trim());
  }

  const valid = (Array.isArray(articles) ? articles : [])
    .map(a => {
      const dateMs = a && a.date != null ? +new Date(a.date) : NaN;
      return { a, dateMs };
    })
    .filter(({ a, dateMs }) => a && a.id && GAME_SET.has(a.game) && isHttpUrl(a.url) && Number.isFinite(dateMs) && dateMs >= cutoffMs && dateMs <= maxFutureMs)
    .sort((x, y) => {
      if (y.dateMs !== x.dateMs) return y.dateMs - x.dateMs;
      // Tie-break: prefer items with Vietnamese title, body text, or cover image
      const score = z => (z.a.viTitle ? 4 : 0) + (z.a.vi || z.a.text ? 2 : 0) + (z.a.imgSrc || z.a.img ? 1 : 0);
      return score(y) - score(x);
    });

  const seenIds = new Set();
  const seenTitles = new Set();
  const out = [];

  for (const { a, dateMs } of valid) {
    const id = String(a.id).trim();
    if (!id || seenIds.has(id)) continue;

    const cls = classifyNews(a, { isOfficialCharacter: charIds.has(id) });
    if (!cls.keep) continue;

    const normEn = normalizeNewsTitle(a.title);
    const normVi = a.viTitle ? normalizeNewsTitle(a.viTitle) : '';
    const keyEn = normEn ? `${a.game}:${normEn}` : '';
    const keyVi = normVi ? `${a.game}:${normVi}` : '';
    if ((keyEn && seenTitles.has(keyEn)) || (keyVi && seenTitles.has(keyVi))) continue;

    seenIds.add(id);
    if (keyEn) seenTitles.add(keyEn);
    if (keyVi) seenTitles.add(keyVi);

    const displayTitle = String(a.viTitle || a.title || '').trim();
    const rawText = String(a.vi || a.text || '');
    const summary = a.summary ? String(a.summary).trim() : excerptSummary(rawText, maxSummaryLen);
    const imgSrc = isHttpUrl(a.imgSrc) ? a.imgSrc.trim() : (isHttpUrl(a.img) ? a.img.trim() : '');
    const img = typeof a.img === 'string' && a.img.startsWith('img/') ? a.img : '';

    out.push({
      id,
      game: a.game,
      tag: NEWS_TAGS.includes(a.tag) ? a.tag : cls.tag,
      title: displayTitle,
      summary,
      url: a.url.trim(),
      img,
      imgSrc,
      source: String(a.source || '').trim(),
      date: isoVN(new Date(dateMs))
    });
  }

  return out.sort((a, b) => +new Date(b.date) - +new Date(a.date)).slice(0, maxItems);
}

export function mergeNews(existing, incoming, dueGames, { now = new Date(), maxAgeDays = NEWS_MAX_AGE_DAYS, maxItems = NEWS_MAX_ITEMS } = {}) {
  const due = dueGames instanceof Set ? dueGames : new Set(dueGames || []);
  const nowMs = now instanceof Date ? +now : +new Date(now);
  const cutoffMs = nowMs - maxAgeDays * 864e5;
  const fresh = item => {
    if (!item || !item.id || !GAME_SET.has(item.game) || !isHttpUrl(item.url)) return false;
    const ms = +new Date(item.date);
    return Number.isFinite(ms) && ms >= cutoffMs;
  };

  const prevById = new Map();
  const kept = [];
  for (const item of (Array.isArray(existing) ? existing : [])) {
    if (!fresh(item)) continue;
    prevById.set(item.id, item);
    if (!due.has(item.game)) kept.push(item);
  }

  const byId = new Map();
  // Incoming items only accepted for due games; preserve previously localized img and summary when unchanged.
  for (const item of (Array.isArray(incoming) ? incoming : [])) {
    if (!fresh(item) || !due.has(item.game)) continue;
    const prev = prevById.get(item.id);
    const sameSrc = prev && prev.img && prev.img.startsWith('img/') && prev.imgSrc === item.imgSrc;
    const merged = {
      ...item,
      img: item.img || (sameSrc ? prev.img : ''),
      summary: (prev && prev.summary) || item.summary
    };
    byId.set(merged.id, merged);
  }

  // Keep still-fresh existing items of due games (e.g. if a source failed or aged off the first page).
  for (const item of (Array.isArray(existing) ? existing : [])) {
    if (!fresh(item) || !due.has(item.game) || byId.has(item.id)) continue;
    byId.set(item.id, item);
  }

  const combined = [...kept, ...byId.values()].sort((a, b) => +new Date(b.date) - +new Date(a.date));
  const seenIds = new Set();
  const seenTitles = new Set();
  const out = [];
  for (const item of combined) {
    if (seenIds.has(item.id)) continue;
    const tKey = `${item.game}:${normalizeNewsTitle(item.title)}`;
    if (tKey !== `${item.game}:` && seenTitles.has(tKey)) continue;
    seenIds.add(item.id);
    seenTitles.add(tKey);
    out.push(item);
    if (out.length >= maxItems) break;
  }
  return out;
}
