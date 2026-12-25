// Upcoming characters crawler:
// Layer 1a (official, 0 extra requests): extracts announced characters from already-crawled
//   articles (HoYoLAB / Kuro / in-game notices) via fast-path TITLE_PATTERNS and a generic
//   "<series> | <name>" / "<series>: <name>" rule guarded by anti-junk signals (cluster >= 3 in 72h,
//   cross-source wiki/nanoka/banner match, or character-intro text/tag signals), plus future banners.
// Layer 1b (official AI fallback): batched Haiku extraction (<= 1 call/game/run, cached by postId)
//   for unresolved official articles that carry character hints.
// Layer 2 (wiki): queries MediaWiki Category:Upcoming_* (timeout-bounded, error-isolated).
//   GI, HSR, ZZZ, and WW wikis are verified from GitHub Actions (.out/leak-spike-actions.md).
import { http, isoVN, uniq } from '../lib/util.mjs';
import { isDroppedNewsTitle } from './news.mjs';
import { extractOfficialCharFallback, readOfficialCharCache } from '../ai/official-chars.mjs';
import { parseProfileCard } from '../lib/profile-card.mjs';

export const RADAR_UA = 'gacha-radar/1.0 (+https://github.com/asteracynth/gacha-hub)';
export const UPCOMING_GAMES = ['gi', 'zzz', 'hsr', 'ww', 'pp'];
export const CLUSTER_MIN_NAMES = 3;
export const CLUSTER_WINDOW_HOURS = 72;
export const MIN_ARTICLE_TEXT_LEN = 40;
const GAME_SET = new Set(UPCOMING_GAMES);

// Launch protagonists that are always released from 1.0 (base page only; variants like "X • Y" stay separate).
export const LAUNCH_PROTAGONISTS = {
  gi: ['Traveler'],
  hsr: ['Trailblazer'],
  ww: ['Rover']
};

export const WIKI_UPCOMING_CONFIG = {
  gi: {
    enabled: true, // đã kiểm chứng OK từ GitHub Actions (reports/source-spike/report.md + .out/leak-spike-actions.md)
    host: 'genshin-impact.fandom.com',
    category: 'Category:Upcoming_Characters',
    sourceName: 'Genshin Impact Wiki',
    iconFile: null
  },
  hsr: {
    enabled: true, // đã kiểm chứng OK từ GitHub Actions (.out/leak-spike-actions.md)
    host: 'honkai-star-rail.fandom.com',
    category: 'Category:Upcoming_Characters',
    sourceName: 'Honkai: Star Rail Wiki',
    iconFile: name => `File:Character_${String(name || '').trim().replace(/ /g, '_')}_Icon.png`
  },
  zzz: {
    enabled: true, // đã kiểm chứng OK từ GitHub Actions (.out/leak-spike-actions.md)
    host: 'zenless-zone-zero.fandom.com',
    category: 'Category:Upcoming_Agents',
    sourceName: 'Zenless Zone Zero Wiki',
    iconFile: null
  },
  ww: {
    enabled: true, // đã kiểm chứng OK từ GitHub Actions (.out/leak-spike-actions.md)
    host: 'wutheringwaves.fandom.com',
    category: 'Category:Upcoming_Resonators',
    sourceName: 'Wuthering Waves Wiki',
    iconFile: null
  },
  pp: {
    enabled: false, // chưa kiểm chứng
    host: 'petit-planet.fandom.com',
    category: 'Category:Upcoming_Characters',
    sourceName: 'Petit Planet Wiki',
    iconFile: null
  }
};

export function normUpcomingName(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '');
}

export function upcomingSlug(name) {
  return String(name || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 40);
}

export function upcomingId(game, name) {
  return `${game}-up-${upcomingSlug(name) || 'char'}`;
}

const isHttpUrl = u => typeof u === 'string' && /^https?:\/\/\S+$/i.test(u.trim());

// Titles that should never be parsed as upcoming character introductions even if they mention a
// character or preview keyword (banners, outfits, weapons, guides, update notices, etc.).
const NON_UPCOMING_RE = new RegExp([
  String.raw`\b(?:event\s*(?:wish|warp|calendar|details|overview|highlights|summary)|signal\s*search|(?:featured\s*)?(?:resonator(?:\/weapon)?\s*)?convene|starsea\s*call|chronicled\s*wish|exclusive\s*channel|banner\s*(?:schedule|details|preview|overview|phase))\b`,
  String.raw`bước\s*nhảy\s*sự\s*kiện|cầu\s*nguyện\s*sự\s*kiện|chỉnh\s*kênh|gọi\s*thuyền\s*biển\s*sao|lịch\s*sự\s*kiện`,
  String.raw`\b(?:outfits?|skins?|costumes?|cosmetics?|weapons?|light\s*cones?|w-?engines?|bangboos?|echoes|artifacts?|relics?|ornaments?|eidolons?|constellations?|mindscape|build\s*guides?|ascension|materials?|trial\s*stages?|web\s*event|story\s*quest|archon\s*quest|companion\s*mission|agent\s*story|hangout\s*event|showcase\s*event|special\s*program|livestreams?|patch\s*notes?|update\s*(?:details|overview|announcement|notes?|maintenance|preview|introduction)|gameplay\s*update|dev(?:eloper)?s?\s*(?:notes?|discussion|radio|talk)|optimizations?|soundtracks?|albums?|concerts?|anecdotes?|collected\s*miscellany)\b`,
  String.raw`trang\s*phục|vũ\s*khí|nón\s*ánh\s*sáng|nhiệm\s*vụ\s*cốt\s*truyện|chương\s*trình\s*đặc\s*biệt|chi\s*tiết\s*cập\s*nhật|nhật\s*ký\s*phát\s*triển|hướng\s*dẫn\s*xây\s*dựng|thử\s*nghiệm\s*nhân\s*vật`
].join('|'), 'i');

const TRAILING_BRAND_RE = /\s*(?:[|–—-]\s*(?:Genshin\s*Impact|Honkai:\s*Star\s*Rail|Zenless\s*Zone\s*Zero|Wuthering\s*Waves|Petit\s*Planet|HoYoLAB|Official)(?:\s*Version\s*\d+\.\d+)?|\((?:Genshin\s*Impact|Honkai:\s*Star\s*Rail|Zenless\s*Zone\s*Zero|Wuthering\s*Waves|Petit\s*Planet)\))\s*$/i;
const LEADING_BRACKET_TAG_RE = /^(?:(?:\([^()]{1,60}\)|（[^（）]{1,60}）|\[[^\[\]]{1,60}\]|【[^【】]{1,60}】)\s*(?:[|:—–-]\s*)?)+(?=\S)/;
const STANDALONE_BRACKET_TAG_RE = /^(?:\([^()]*\)|（[^（）]*）|\[[^\[\]]*\]|【[^【】]*】)$/;

export function stripLeadingBracketTags(raw) {
  return String(raw || '').trim().replace(LEADING_BRACKET_TAG_RE, '').trim();
}

// Ordered announcement prefix matchers: { re, kind }
// kind: 'review' expects "<Epithet> — <Name>" after the prefix; 'prefix' expects "<Name(s)>".
const TITLE_PATTERNS = [
  {
    kind: 'prefix',
    re: /(?:Extraterrestrial\s+Satellite\s+Communication|Liên\s+Lạc\s+Vệ\s+Tinh\s+Ngoài\s+Hành\s+Tinh)\s*[|:—–-]\s*(.+)$/i
  },
  {
    kind: 'prefix',
    re: /\bDrip(?:\s+Marketing)?\s*[|:—–-]\s*(.+)$/i
  },
  {
    kind: 'review',
    re: /\bResonator\s+Review\s*[|:—–-]\s*(.+)$/i
  },
  {
    kind: 'review',
    re: /\bProfile\s+Reveal\s*[|:—–-]\s*(.+)$/i
  },
  {
    kind: 'prefix',
    re: /\b(?:New\s+)?(?:(?:5-?Star|4-?Star|5★|4★|S-?Rank|A-?Rank)\s+)?(?:Character|Agent|Resonator)s?\s+(?:Record|Preview|Profile|Overview|Introduction|Reveal|Teaser|Demo|(?:Skill\s+|Combat\s+)?Showcase|Combat\s+Intel|Spotlight|Dossier|Intel)\s*[|:—–-]\s*(.+)$/i
  },
  {
    kind: 'prefix',
    re: /\bNew\s+(?:(?:5-?Star|4-?Star|5★|4★|S-?Rank|A-?Rank)\s+)?(?:Characters?|Agents?|Resonators?)\s*[|:—–-]\s*(.+)$/i
  },
  {
    kind: 'prefix',
    re: /(?:(?:Giới\s+Thiệu|Hồ\s+Sơ|Tình\s+Báo|Hé\s+Lộ|Ra\s+Mắt)\s+(?:Nhân\s+Vật|Người\s+Đại\s+Diện)|(?:Nhân\s+Vật|Người\s+Đại\s+Diện)\s+Mới(?:\s+(?:5\s*Sao|4\s*Sao|Cấp\s*S|Cấp\s*A))?)\s*[|:—–-]\s*(.+)$/i
  },
  {
    kind: 'introducing',
    re: /\bIntroducing(?:\s*[|:—–-]\s*|\s+)(.+)$/i
  }
];

const CHAR_EPITHET_RE = /^([A-ZÀ-Ỹ][A-Za-zÀ-ỹ.'’-]{1,20}(?:\s+[A-ZÀ-Ỹ][A-Za-zÀ-ỹ.'’-]{1,20})?)\s*(?::|—|–)\s*((?:The\s+)?[A-ZÀ-Ỹ][A-Za-zÀ-ỹ'’\s-]{2,45})$/;

const LEADING_DESC_RE = /^(?:(?:the|our|all-?new|new|limited|upcoming|playable|featured)\s+)*(?:(?:5-?star|4-?star|5★|4★|s-?rank|a-?rank)\s+)?(?:(?:pyro|hydro|anemo|electro|dendro|cryo|geo|physical|fire|ice|lightning|wind|quantum|imaginary|ether|spectro|havoc|aero|fusion|glacio)\s+)?(?:(?:characters?|agents?|resonators?|nhân\s+vật|người\s+đại\s+diện)\s*[:—–-]?\s*)?/i;

const NON_CHAR_WORD_RE = new RegExp([
  String.raw`\b(?:Genshin|Honkai|Zenless|Wuthering|Identity|Petit|Teamfight|TFT|HoYoLAB|HoYoFair|Kuro|Riot|PlayStation|Xbox|Steam|Mobile|Cloud|Discord|Twitch|YouTube|Amazon|Instagram|Version|Patch|Update|Event|Notice|Guide|Dev|Developer|Special|Program|Season|Set|Livestream|Trailer|Teaser|Preview|Announcement|Roadmap|Collab|Anniversary|Concert|Tournament|Championship|Main|Story|Archon|Trailblaze|New|Upcoming|Limited|Official|Global|Closed|Open|Beta|Server|Client|Launcher|Summer|Winter|Spring|Autumn|Soundtrack|Album|Music|OST|World|Region|Area|Map|Mode|System|Feature|Gameplay|Combat|Quest|Mission|Chapter|Festival|Carnival|Expo|Report|Summary|Recap|Highlights|Notes|Letter|Diary|Chronicle|Archive|Collection|Series|Journey|Travel|Awards|Cup|League|Finals|Schedule|Calendar|Content|Overview|Details|Weapon|Outfit|Skin|Costume|Cosmetic|Banner|Rerun|Tour|Warp|Wish|Convene|Channel|Phase|Part|Stage|Trial|Shop|Store|Pack|Reward|Rewards|Bonus|Check|All|More|News|Info|Tutorial|Tool|Market|Hotline|Feedback)\b`,
  String.raw`(?<![A-Za-zÀ-ỹ])(?:Phiên\s+Bản|Cập\s+Nhật|Sự\s+Kiện|Thông\s+Báo|Hướng\s+Dẫn|Lịch\s+(?:Trình|Sự\s+Kiện)|Tổng\s+Quan|Chi\s+Tiết|Giới\s+Thiệu|Nhật\s+Ký|Ghi\s+Chú|Chương\s+Trình|Phát\s+Sóng|Kỷ\s+Niệm|Hợp\s+Tác|Giải\s+Đấu|Chế\s+Độ|Hệ\s+Thống|Nội\s+Dung)(?![A-Za-zÀ-ỹ])`
].join('|'), 'i');

const TRAILING_NOISE_RE = /\b(?:rerun|re-run|banner|tour|story|trailer|event)\s*$/i;

const META_PAREN_RE = /\s*\(([^()]{1,40})\)\s*$/;
const META_WORD_RE = /\b(?:pyro|hydro|anemo|electro|dendro|cryo|geo|physical|fire|ice|lightning|wind|quantum|imaginary|ether|spectro|havoc|aero|fusion|glacio|5-?star|4-?star|5★|4★|s-?rank|a-?rank|sword|claymore|polearm|bow|catalyst|broadblade|gauntlets|pistols|rectifier|destruction|hunt|erudition|harmony|nihility|preservation|abundance|remembrance|attack|stun|anomaly|support|defense|rupture)\b/i;

// Additional title/series/token guards for the generic "<series> | <right>" and "<series>: <right>" rule.
const GENERIC_TITLE_BLOCK_RE = new RegExp([
  String.raw`\b(?:ost|music(?:\s*video)?|symphony|mv|pv|trailers?|merch(?:andise)?|goods|figures?|plush(?:ie)?s?|acrylic|keychains?|desk\s*mats?|collab(?:oration)?s?|crossovers?|cafes?|concerts?|expos?|festivals?|carnivals?|comics?|mangas?|webtoons?|interviews?|podcasts?|behind\s*the\s*scenes|wallpapers?|avatars?|stickers?|emojis?|fan\s*arts?|cosplays?|giveaways?|raffles?|contests?|guides?|walkthroughs?|tips|faq|patch(?:es)?|hotfix(?:es)?|maintenance|compensation|surveys?|questionnaires?|check-?ins?|events?|warps?|wishes?|convenes?|signal\s*search|banners?|reruns?|re-runs?|endgame|abyss|simulated\s*universe|divergent\s*universe|memory\s*of\s*chaos|pure\s*fiction|apocalyptic\s*shadow|hollow\s*zero|shiyu\s*defense|deadly\s*assault|imaginarium\s*theater|stygian\s*onslaught|tower\s*of\s*adversity|whimpering\s*wastes|top-?ups?|shops?|stores?|bundles?|packs?|discounts?|sales?|awards?|anniversary|roadmaps?|recaps?|summaries|overviews?|highlights|schedules?|calendars?|scene\s*\d+)\b`,
  String.raw`sự\s*kiện|nhạc\s*nền|hòa\s*nhạc|hợp\s*tác|vật\s*phẩm|hình\s*nền|bảo\s*trì|khảo\s*sát|tặng\s*quà|truyện\s*tranh|hướng\s*dẫn|tổng\s*hợp`
].join('|'), 'i');

const GENERIC_SERIES_BLOCK_RE = /\b(?:story|chapter|quest|mission|world|region|area|map|exploration|mode|system|feature|gameplay|version|patch|season|set|phase|part|act|vol|volume|episode|dev|developer|developers|radio|notes|diary|letter|voice\s+of\s+the\s+galaxy|official\s+news|news|info|notice|announcement|hoyolab|hoyofair|hoyoverse|genshin|honkai|star\s+rail|zenless|wuthering|petit\s+planet|kuro|riot|playstation|xbox|steam|mobile|cloud|twitch|youtube|discord)\b/i;

const GENERIC_STOP_WORD_RE = /^(?:at|the|a|an|of|in|on|to|for|with|from|into|by|as|is|are|be|was|were|will|can|your|our|my|his|her|their|this|that|these|those|how|what|why|when|where|who|all|every|some|any|more|most|join|watch|play|win|earn|get|claim|redeem|share|comment|now|live|here|soon|coming|welcome|back|home|scene|episode|ep|part|vol|volume|act|chapter|brief|recap|summary|overview|highlights|details|list|top|best|first|last|end|beginning|things|stuff|goods|merch|merchandise|figure|plush|badge|keychain|acrylic|poster|card|desk|mat|cafe|tea|coffee|cup|feast|together|symphony|concert|music|song|ost|album|soundtrack|comic|manga|webtoon|interview|podcast|radio|vlog|diary|letter|notes|guide|tips|faq|rules|policy|terms|notice|announcement|update|patch|hotfix|maintenance|compensation|survey|questionnaire|giveaway|raffle|contest|quiz|poll|event|campaign|promo|promotion|sale|discount|bundle|pack|shop|store|market|ticket|tickets|pass|reward|rewards|bonus|gift|gifts|prize|prizes|winner|winners|wallpaper|wallpapers|avatar|avatars|sticker|stickers|emoji|emojis|frame|frames|widget|tool|map|chronicle|checkin|check-in|login|sign-in|birthday|anniversary|collab|collaboration|crossover|expo|festival|carnival|tour|finals|championship|tournament|cup|league|awards|roadmap|stream|livestream|program|special|trailer|teaser|pv|mv|demo|showcase|preview|review|intel|report|dossier|record|profile|story|quest|mission|mode|system|feature|gameplay|combat|trial|stage|domain|abyss|universe|memory|chaos|fiction|shadow|hollow|defense|assault|theater|onslaught|tower|adversity|wastes|weapon|weapons|outfit|outfits|skin|skins|costume|costumes|relic|relics|artifact|artifacts|ornament|ornaments|cone|cones|engine|engines|bangboo|bangboos|echo|echoes|banner|banners|warp|wish|convene|channel|rerun|re-run|version|season|set|phase|server|client|launcher|beta|global|official|new|upcoming|limited|exclusive|free|daily|weekly|monthly|seasonal)$/i;

const NAME_PARTICLE_RE = /^(?:de|da|di|du|del|la|le|von|van|al)$/i;

const PROTAGONIST_VARIANT_RE = /^(Trailblazer|Traveler|Rover)\s*[:•·—–-]\s*(.+)$/i;
const BARE_PROTAGONIST_RE = /^(?:Trailblazer|Traveler|Rover)$/i;

// Text/tag signals indicating an official character introduction post (EN + VI).
const CHAR_TEXT_SIGNAL_RE = new RegExp([
  String.raw`\b(?:(?:english|japanese|chinese|korean|en|jp|cn|kr)\s*va|voice\s*actor|cv)\s*[:：]`,
  String.raw`\b(?:combat\s*type|path|vision|constellation|attribute|specialty|faction|weapon\s*type|rarity|affiliation|forte\s*circuit|resonance\s*(?:liberation|skill|chain)|basic\s*atk|ultimate|talent|technique|core\s*passive)\s*[:：]`,
  String.raw`\b(?:new\s+(?:(?:5-?star|4-?star|5★|4★|s-?rank|a-?rank|playable)\s+)?(?:character|agent|resonator)|character\s+(?:preview|profile|introduction|overview|dossier|record|reveal)|agent\s+(?:record|intel|dossier|preview|profile)|resonator\s+(?:profile|preview|overview|review|showcase)|drip\s+marketing)\b`,
  String.raw`(?:diễn\s+viên\s+lồng\s+tiếng|vận\s+mệnh|thuộc\s+tính|nguyên\s+tố|cung\s+mệnh|phe\s+phái|tuyệt\s+kỹ|chiến\s+kỹ|thiên\s+phú|bí\s+kỹ)\s*[:：]`,
  String.raw`(?:nhân\s+vật\s+(?:mới|5\s*sao|4\s*sao)|người\s+đại\s+diện\s+(?:mới|cấp\s*[sa])|giới\s+thiệu\s+nhân\s+vật|hồ\s+sơ\s+nhân\s+vật|tình\s+báo\s+(?:nhân\s+vật|người\s+đại\s+diện))`
].join('|'), 'i');

const CHAR_TAG_SIGNAL_RE = /\b(?:character|agent|resonator|drip)\b|nhân\s*vật|người\s*đại\s*diện/i;

// Protagonist policy:
// - New protagonist path/element/form variants ("Trailblazer: Finality", "Traveler: Cryo", "Rover: Havoc")
//   are normalized to "<Protagonist> • <Variant>" so isVariantName() keeps them distinct from the 1.0 base.
// - Bare default protagonists ("Trailblazer", "Traveler", "Rover") are excluded as already released since launch.
export function normalizeProtagonistName(raw) {
  const s = String(raw || '').trim();
  if (!s) return { isProtagonist: false, name: '' };
  if (BARE_PROTAGONIST_RE.test(s)) return { isProtagonist: true, name: '' };
  const m = s.match(PROTAGONIST_VARIANT_RE);
  if (!m) return { isProtagonist: false, name: s };
  const base = m[1][0].toUpperCase() + m[1].slice(1).toLowerCase();
  const suffix = m[2].trim().replace(/^[\s"'“”‘’()\[\]:;,.—–-]+|[\s"'“”‘’()\[\]:;,.—–!?.]+$/g, '');
  const words = suffix.split(/\s+/).filter(Boolean);
  if (
    !suffix ||
    words.length < 1 ||
    words.length > 2 ||
    /\d/.test(suffix) ||
    NON_CHAR_WORD_RE.test(suffix) ||
    words.some(w => !/^[A-ZÀ-Ỹ]/.test(w) || GENERIC_STOP_WORD_RE.test(w))
  ) {
    return { isProtagonist: true, name: '' };
  }
  return { isProtagonist: true, name: `${base} • ${suffix}` };
}

const ENGLISH_CONNECTOR_WORD_RE = /\b(?:of|and|the|in|to)\b/i;

export function isValidCharacterName(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length < 2 || s.length > 36) return false;
  if (!/^[A-ZÀ-Ỹ]/.test(s)) return false;
  if (/\d\.\d|\bV\d/i.test(s)) return false;
  if (/^\d+$/.test(s)) return false;
  if (/[!?@#$%^*=+<>{}[\]\\]/.test(s)) return false;
  const words = s.split(/[\s•·:–—-]+/).filter(Boolean);
  if (words.length < 1 || words.length > 4) return false;
  if (ENGLISH_CONNECTOR_WORD_RE.test(s)) return false;
  if (NON_CHAR_WORD_RE.test(s)) return false;
  return true;
}

function isStrictGenericName(raw) {
  const s = String(raw || '').trim();
  if (!isValidCharacterName(s)) return false;
  if (BARE_PROTAGONIST_RE.test(s)) return false;
  if (/[.…]$/.test(s)) return false;
  const tokens = s.split(/[\s•·:]+/).filter(Boolean);
  if (tokens.length < 1 || tokens.length > 4) return false;
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i];
    const cleanTok = tok.replace(/^['’]+|['’]+$/g, '');
    if (!cleanTok) return false;
    if (GENERIC_STOP_WORD_RE.test(cleanTok)) return false;
    const isMidParticle = i > 0 && i < tokens.length - 1 && tokens.length >= 3 && NAME_PARTICLE_RE.test(cleanTok);
    if (!isMidParticle && !/^[A-ZÀ-Ỹ]/.test(cleanTok)) return false;
  }
  return true;
}

function normSeriesKey(raw) {
  return String(raw || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function unwrapQuotes(raw) {
  let s = String(raw || '').trim();
  while (s.length >= 2) {
    const a = s[0], b = s[s.length - 1];
    if (
      (a === '"' && b === '"') ||
      (a === '“' && b === '”') ||
      (a === "'" && b === "'") ||
      (a === '[' && b === ']') ||
      (a === '《' && b === '》') ||
      (a === '【' && b === '】')
    ) {
      s = s.slice(1, -1).trim();
    } else break;
  }
  return s;
}

export function hasCharacterTextSignal(article) {
  if (!article || typeof article !== 'object') return false;
  if (Array.isArray(article.tags) && article.tags.some(t => typeof t === 'string' && CHAR_TAG_SIGNAL_RE.test(t))) {
    return true;
  }
  const body = `${String(article.text || '').slice(0, 2500)}\n${String(article.vi || '').slice(0, 2500)}`.trim();
  if (!body) return false;
  return CHAR_TEXT_SIGNAL_RE.test(body);
}

function hasReadableArticleText(article) {
  if (!article || typeof article !== 'object') return false;
  const tLen = String(article.text || '').trim().length;
  const vLen = String(article.vi || '').trim().length;
  return Math.max(tLen, vLen) >= MIN_ARTICLE_TEXT_LEN;
}

// Generic series parser: "<any series> | <right>" or "<any series>: <right>".
// Returns { series, seriesKey, names } or null. Does NOT accept on title shape alone — callers
// must additionally require at least one anti-junk signal (cluster / corroboration / text signal).
export function extractGenericSeriesCandidate(title, viTitle = '') {
  const t = String(title || '').trim();
  const vt = String(viTitle || '').trim();
  const combined = [t, vt].filter(Boolean).join(' | ');
  if (!combined) return null;

  if (isDroppedNewsTitle(t, vt)) return null;
  if (NON_UPCOMING_RE.test(combined)) return null;
  if (GENERIC_TITLE_BLOCK_RE.test(combined)) return null;

  for (const candidate of [t, vt].filter(Boolean)) {
    const stripped = stripLeadingBracketTags(candidate.replace(TRAILING_BRAND_RE, '').trim());
    if (TRAILING_NOISE_RE.test(stripped.replace(/[\s"'“”‘’()\[\]!?.]+$/, ''))) continue;

    let rawSeries = '';
    let rawRight = '';
    const pipeIdx = stripped.lastIndexOf('|');
    if (pipeIdx > 0) {
      const leftAll = stripped.slice(0, pipeIdx).trim();
      rawSeries = leftAll.includes('|') ? leftAll.split('|').pop().trim() : leftAll;
      rawRight = stripped.slice(pipeIdx + 1).trim();
    } else {
      const cm = stripped.match(/^([^:：]+?)[:：]\s+(.+)$/);
      if (cm) {
        const leftCandidate = unwrapQuotes(cm[1].trim());
        const leftWords = leftCandidate.split(/\s+/).filter(Boolean);
        // Require >= 2 words on the left of ':' so "<CharName>: <Epithet>" is not misread as a series.
        if (leftWords.length >= 2 && !BARE_PROTAGONIST_RE.test(leftWords[0])) {
          rawSeries = leftCandidate;
          rawRight = cm[2].trim();
        }
      }
    }

    if (!rawSeries || !rawRight) continue;
    const series = unwrapQuotes(stripLeadingBracketTags(rawSeries)).replace(/^[\s"'“”‘’()\[\]:;,.—–-]+|[\s"'“”‘’()\[\]:;,.—–-]+$/g, '').trim();
    const seriesKey = normSeriesKey(series);
    if (seriesKey.length < 3) continue;
    if (GENERIC_SERIES_BLOCK_RE.test(series)) continue;

    if (rawRight.length > 60 || /[.…!?]$/.test(rawRight) || /[;!?]/.test(rawRight)) continue;
    // A purely double-quoted right-hand side is a title/subtitle unless it contains "<ValidName>: <Epithet>".
    const rightQuoted = rawRight.match(/^["“]([^"”]+)["”]$/);
    if (rightQuoted) {
      const inner = rightQuoted[1].trim();
      const ci = inner.indexOf(':');
      if (ci > 0) {
        const head = cleanSingleSegment(inner.slice(0, ci).trim());
        if (isStrictGenericName(head)) return { series, seriesKey, names: [head] };
      }
      continue;
    }

    // Handle "<ValidName>: <Multi-word Epithet>" before list splitting so "and" inside the epithet is not split into a fake name.
    const colonIdx = rawRight.indexOf(':');
    if (colonIdx > 0 && !/[—–]/.test(rawRight.slice(0, colonIdx))) {
      const rawHead = rawRight.slice(0, colonIdx).trim();
      const rawTail = rawRight.slice(colonIdx + 1).trim();
      const tailWords = rawTail.split(/\s+/).filter(Boolean);
      const tailIsEpithet = tailWords.length >= 2 || ENGLISH_CONNECTOR_WORD_RE.test(rawTail);
      if (tailIsEpithet && !/,|(?:\s+(?:&|and|và)\s+)/i.test(rawHead)) {
        const proto = normalizeProtagonistName(rawRight);
        if (proto.isProtagonist) {
          if (proto.name && isStrictGenericName(proto.name)) return { series, seriesKey, names: [proto.name] };
          continue;
        }
        const headName = cleanSingleSegment(rawHead);
        if (isStrictGenericName(headName)) return { series, seriesKey, names: [headName] };
        continue;
      }
    }

    const hasListSep = /,|(?:\s+(?:&|and|và)\s+)/i.test(rawRight);
    const segments = hasListSep
      ? rawRight.split(/\s*,\s*(?:(?:and|&|và)\s+)?|\s+(?:and|&|và)\s+|\s*&\s*/i)
      : [rawRight];

    const names = [];
    let allValid = true;
    for (const seg of segments) {
      const cleanedSeg = cleanSingleSegment(seg);
      if (!isStrictGenericName(cleanedSeg)) {
        allValid = false;
        break;
      }
      names.push(cleanedSeg);
    }
    if (allValid && names.length) {
      return { series, seriesKey, names: uniq(names) };
    }
  }

  return null;
}

// Hints that an unresolved official article may still announce a character and warrants Layer 1b AI fallback.
export function hasOfficialAiHint(article) {
  if (!article || !article.title) return false;
  const t = String(article.title || '').trim();
  const vt = String(article.viTitle || '').trim();
  const combined = [t, vt].filter(Boolean).join(' | ');
  if (!combined) return false;
  if (isDroppedNewsTitle(t, vt)) return false;
  if (NON_UPCOMING_RE.test(combined)) return false;
  if (GENERIC_TITLE_BLOCK_RE.test(combined)) return false;
  if (extractGenericSeriesCandidate(t, vt)) return true;
  if (hasCharacterTextSignal(article)) return true;
  if (/[•·]/.test(t)) return true;
  if (/\b(?:character|agent|resonator|playable|va|cv)\b|nhân\s*vật|người\s*đại\s*diện/i.test(combined)) return true;
  return false;
}

function cleanSingleSegment(raw, { isReview = false } = {}) {
  let s = String(raw || '').trim();
  // Remove trailing game branding
  s = s.replace(TRAILING_BRAND_RE, '').trim();
  // Reject purely double-quoted subtitles unless they contain "<ValidName>: <Epithet>"
  const wholeDoubleQuoted = s.match(/^["“]([^"”]+)["”]$/);
  if (wholeDoubleQuoted) {
    const inner = wholeDoubleQuoted[1].trim();
    const ci = inner.indexOf(':');
    if (ci <= 0) return '';
    const head = inner.slice(0, ci).trim();
    const tail = inner.slice(ci + 1).trim();
    const tailWords = tail.split(/\s+/).filter(Boolean);
    if (tailWords.length < 2 && !ENGLISH_CONNECTOR_WORD_RE.test(tail)) return '';
    s = head;
  } else if (/^['\[].+['\]]$/.test(s)) {
    const first = s[0], last = s[s.length - 1];
    if ((first === "'" && last === "'") || (first === '[' && last === ']')) {
      s = s.slice(1, -1).trim();
    }
  }
  // Reject segments ending with rerun/banner/tour/story/trailer/event (not a new character)
  if (TRAILING_NOISE_RE.test(s.replace(/[\s"'“”‘’()\[\]!?.]+$/, ''))) return '';
  // Remove leading quoted epithet before a name: `"Frostcrown Revival" Anastasya` -> `Anastasya`
  const leadQuoted = s.match(/^["“][^"”]{2,60}["”]\s*(?:[—–:-]\s*)?(.+)$/);
  if (leadQuoted && leadQuoted[1].trim()) s = leadQuoted[1].trim();
  // Remove trailing quoted epithet after a name: `Danica "Winter Palace's Attendant Shadow"` -> `Danica`
  const trailQuoted = s.match(/^(.+?)\s+["“][^"”]{2,60}["”]$/);
  if (trailQuoted && trailQuoted[1].trim()) s = trailQuoted[1].trim();

  // Handle "<Epithet> — <Name>" (especially Kuro Resonator Review) vs "<Name> —/- <Epithet>".
  // Em/en dash may have no spaces ("Astral Mapping—Mornye"); a hyphen only counts with spaces ("Fury-Type" stays whole).
  const dashParts = s.split(/\s*[—–]\s*|\s+-\s+/).filter(Boolean);
  if (dashParts.length >= 2) {
    const left = dashParts[0].trim();
    const right = dashParts[dashParts.length - 1].trim();
    const leftLooksEpithet = isReview || /'s\b|s'\b|\b(?:of|the|in|from|under|beyond|for)\b/i.test(left) || left.split(/\s+/).length >= 3;
    const rightWordCount = right.split(/\s+/).length;
    if (leftLooksEpithet && rightWordCount >= 1 && rightWordCount <= 3) s = right;
    else s = left;
  }

  // Strip leading role/rarity/element descriptors ("New 5-Star Resonator Brant" -> "Brant")
  s = s.replace(LEADING_DESC_RE, '').trim();
  // Strip trailing metadata parentheticals like "(Cryo)" or "(S-Rank)"
  const paren = s.match(META_PAREN_RE);
  if (paren && META_WORD_RE.test(paren[1])) s = s.slice(0, paren.index).trim();
  // Normalize launch protagonist variants ("Trailblazer: Finality" -> "Trailblazer • Finality")
  // BEFORE generic colon truncation so multi-word variants are not stripped down to bare protagonist.
  const protoPre = normalizeProtagonistName(s);
  if (protoPre.isProtagonist) return protoPre.name;

  // Handle "<Name>: <Epithet>" (keep "<Name>: <SingleVariant>" like "Yangyang: Xuanling" intact)
  const colonIdx = s.indexOf(':');
  if (colonIdx > 0) {
    const head = s.slice(0, colonIdx).trim();
    const tail = s.slice(colonIdx + 1).trim();
    const tailWords = tail.split(/\s+/).filter(Boolean);
    if (tailWords.length >= 2 || /^(?:the|a|an|of|in|to|for)\b/i.test(tail)) {
      s = head;
    }
  }

  // Handle possessive phrase "X's <word> Y" -> keep Y if valid, otherwise reject
  if (/['’]s\s+/i.test(s)) {
    const pm = s.match(/^.+?['’]s\s+\S+\s+(.+)$/i);
    if (!pm) return '';
    s = pm[1].trim();
  }

  // Re-apply descriptor & edge cleanup after colon/possessive stripping
  s = s.replace(LEADING_DESC_RE, '').trim();
  s = s.replace(/^[\s"'“”‘’()\[\]:;,.—–-]+|[\s"'“”‘’()\[\]:;,.—–!?.]+$/g, '').trim();
  const protoPost = normalizeProtagonistName(s);
  if (protoPost.isProtagonist) return protoPost.name;
  return s;
}

function splitCandidateList(text, opts = {}) {
  const cleanedWhole = String(text || '').replace(TRAILING_BRAND_RE, '').trim();
  if (!cleanedWhole) return [];

  // A purely double-quoted right-hand side (e.g. Character Demo - "Intermission Flight") is a subtitle,
  // unless it has the "<ValidName>: <Epithet>" shape (e.g. Character Demo - "Danica: Sea of Ice and Steel").
  const wholeQuoted = cleanedWhole.match(/^["“]([^"”]+)["”]$/);
  if (wholeQuoted) {
    const inner = wholeQuoted[1].trim();
    const ci = inner.indexOf(':');
    if (ci > 0) {
      const proto = normalizeProtagonistName(inner);
      if (proto.isProtagonist) return proto.name ? [proto.name] : [];
      const head = cleanSingleSegment(inner.slice(0, ci).trim(), opts);
      return isValidCharacterName(head) ? [head] : [];
    }
    return [];
  }

  // Strip leading descriptor before splitting lists ("New 5-Star Characters: A, B & C")
  const stripped = cleanedWhole.replace(LEADING_DESC_RE, '').trim();

  // Handle "<ValidName>: <Epithet>" before list splitting so "and" inside the epithet (e.g. "Danica: Sea of Ice and Steel")
  // is never split into a separate fake character name.
  if (!opts.isReview) {
    const colonIdx = stripped.indexOf(':');
    if (colonIdx > 0 && !/[—–]/.test(stripped.slice(0, colonIdx))) {
      const rawHead = stripped.slice(0, colonIdx).trim();
      const rawTail = stripped.slice(colonIdx + 1).trim();
      const tailWords = rawTail.split(/\s+/).filter(Boolean);
      const tailIsEpithet = tailWords.length >= 2 || ENGLISH_CONNECTOR_WORD_RE.test(rawTail);
      if (tailIsEpithet && !/,|(?:\s+(?:&|and|và)\s+)/i.test(rawHead)) {
        const proto = normalizeProtagonistName(stripped);
        if (proto.isProtagonist) return proto.name ? [proto.name] : [];
        const headName = cleanSingleSegment(rawHead, opts);
        return isValidCharacterName(headName) ? [headName] : [];
      }
    }
  }

  // Check if the text is a list ("A, B & C", "A and B", "A, B và C") rather than a single epithet
  const hasListSep = /,|(?:\s+(?:&|and|và)\s+)/i.test(stripped);
  const parts = hasListSep
    ? stripped.split(/\s*,\s*(?:(?:and|&|và)\s+)?|\s+(?:and|&|và)\s+|\s*&\s*/i)
    : [cleanedWhole];

  const out = [];
  for (const part of parts) {
    const name = cleanSingleSegment(part, opts);
    if (isValidCharacterName(name)) out.push(name);
  }
  return uniq(out);
}

export function extractCharacterNamesFromTitle(title, viTitle = '') {
  const t = String(title || '').trim();
  const vt = String(viTitle || '').trim();
  const combined = [t, vt].filter(Boolean).join(' | ');
  if (!combined) return [];

  // Reuse news.mjs deny-list (giveaways, surveys, wallpapers, avatars, birthdays, maintenance, etc.)
  if (isDroppedNewsTitle(t, vt)) return [];
  if (NON_UPCOMING_RE.test(combined)) return [];

  // Try English title first (canonical character names for wiki portraits & banner matching), then Vietnamese
  for (const candidate of [t, vt].filter(Boolean)) {
    const stripped = stripLeadingBracketTags(candidate.replace(TRAILING_BRAND_RE, '').trim());
    if (TRAILING_NOISE_RE.test(stripped.replace(/[\s"'“”‘’()\[\]!?.]+$/, ''))) continue;
    for (const { kind, re } of TITLE_PATTERNS) {
      const m = stripped.match(re);
      if (!m || !m[1]) continue;
      if (kind === 'introducing' && /^(?:the\s+)?(?:new\s+)?(?:version|patch|set|season|update|event|mode|system|feature|map|region|gameplay|story|chapter|quest|tool|store|banner|convene|warp|wish|weapon|outfit|skin|light\s*cone|w-?engine)\b/i.test(m[1].trim())) {
        continue;
      }
      // When a valid character name precedes the pattern (e.g. `Robin Character Demo - "Intermission Flight"`),
      // that preceding name is the character and the trailing part is the video/episode subtitle.
      if (kind === 'prefix' && m.index > 0) {
        const rawBefore = stripped.slice(0, m.index).trim();
        const segBefore = rawBefore.includes('|') ? rawBefore.split('|').pop().trim() : rawBefore;
        const prefixBefore = stripLeadingBracketTags(segBefore);
        if (prefixBefore && !STANDALONE_BRACKET_TAG_RE.test(prefixBefore)) {
          const beforeName = cleanSingleSegment(prefixBefore);
          if (isValidCharacterName(beforeName)) return [beforeName];
        }
      }
      const names = splitCandidateList(m[1], { isReview: kind === 'review' });
      if (names.length) return names;
    }

    // Fallback: "<Name>: <Epithet>" or "<Name> — <Epithet>" (matches news.mjs character epithet rule)
    const em = stripped.match(CHAR_EPITHET_RE);
    if (em) {
      const head = em[1].trim();
      const epithet = em[2].trim();
      const epWords = epithet.split(/\s+/).filter(Boolean);
      if (epWords.length >= 2 && epWords.length <= 6 && !/\d/.test(epithet) && !NON_CHAR_WORD_RE.test(epithet) && isValidCharacterName(head)) {
        return [head];
      }
    }
  }

  return [];
}

function extractVersion(title, text = '', viTitle = '', viText = '') {
  const head = `${title || ''}\n${viTitle || ''}`;
  const body = `${String(text || '').slice(0, 1500)}\n${String(viText || '').slice(0, 1500)}`;
  const m = head.match(/\b(?:Version|Ver\.?|Phiên\s*Bản|V)\s*(\d+\.\d+)\b/i)
    || body.match(/\b(?:Version|Ver\.?|Phiên\s*Bản)\s*(\d+\.\d+)\b/i);
  return m ? m[1] : undefined;
}

function extractAllVersions(str) {
  return [...String(str || '').matchAll(/\b(?:Version|Ver\.?|Phiên\s*Bản)\s*(\d+\.\d+)\b/gi)].map(m => m[1]);
}

function compareVersion(a, b) {
  const [aMaj, aMin] = String(a || '0.0').split('.').map(Number);
  const [bMaj, bMin] = String(b || '0.0').split('.').map(Number);
  return aMaj !== bMaj ? aMaj - bMaj : aMin - bMin;
}

function inferClusterVersion(clusterEntries, gameArticles) {
  // 1. Version mentioned directly in any article of the cluster itself
  const counts = new Map();
  for (const e of clusterEntries) {
    const v = extractVersion(e.article.title, e.article.text, e.article.viTitle, e.article.vi);
    if (v) counts.set(v, (counts.get(v) || 0) + 1);
  }
  if (counts.size) {
    return [...counts.entries()].sort((a, b) => b[1] - a[1] || compareVersion(b[0], a[0]))[0][0];
  }

  // 2. Nearby (+-7 days) Special Program or region-teaser articles of the same game
  const times = clusterEntries.map(e => Date.parse(e.article.date || '')).filter(Number.isFinite);
  if (!times.length) return undefined;
  const minMs = Math.min(...times);
  const maxMs = Math.max(...times);
  const NEAR_MS = 7 * 864e5;

  const clusterIds = new Set(clusterEntries.map(e => e.article.id).filter(Boolean));
  const clusterNames = new Set(clusterEntries.flatMap(e => e.names).map(n => n.toLowerCase()));
  const clusterText = clusterEntries.map(e => `${e.article.title || ''} ${e.article.text || ''}`).join('\n').toLowerCase();

  let bestTeased = null;
  for (const a of gameArticles) {
    if (!a || (a.id && clusterIds.has(a.id))) continue;
    const ms = Date.parse(a.date || '');
    if (!Number.isFinite(ms) || ms < minMs - NEAR_MS || ms > maxMs + NEAR_MS) continue;

    const titleStr = `${a.title || ''} ${a.viTitle || ''}`;
    const bodyStr = `${String(a.text || '').slice(0, 2500)} ${String(a.vi || '').slice(0, 2500)}`;
    const allVers = uniq([...extractAllVersions(titleStr), ...extractAllVersions(bodyStr)]);
    if (!allVers.length) continue;

    // 2a. Special Program post whose body teases a higher version (e.g. Version 4.8 Special Program teasing Version 5.0)
    if (/\bSpecial\s+Program\b|Chương\s+Trình\s+Đặc\s+Biệt/i.test(titleStr)) {
      const spVer = extractVersion(a.title, '', a.viTitle, '');
      const higher = spVer ? allVers.filter(v => compareVersion(v, spVer) > 0) : [];
      if (higher.length) {
        const top = higher.sort(compareVersion).pop();
        if (!bestTeased || compareVersion(top, bestTeased) > 0) bestTeased = top;
        continue;
      }
    }

    // 2b. Nearby post that shares a character name or a quoted/pipe region prefix with the cluster text
    const fullLower = `${titleStr}\n${bodyStr}`.toLowerCase();
    const mentionsChar = [...clusterNames].some(n => n.length >= 4 && fullLower.includes(n));
    const leftPrefix = String(a.title || '').includes('|')
      ? unwrapQuotes(String(a.title).split('|')[0].trim()).toLowerCase()
      : '';
    const sharesRegion = leftPrefix.length >= 6 && clusterText.includes(leftPrefix);
    if (mentionsChar || sharesRegion) {
      const top = allVers.sort(compareVersion).pop();
      if (!bestTeased || compareVersion(top, bestTeased) > 0) bestTeased = top;
    }
  }

  return bestTeased || undefined;
}

function buildCorroboratedMap(corroborated, items, nowDate) {
  const byGame = new Map();
  const add = (game, name) => {
    if (!game || !name) return;
    const k = normUpcomingName(name);
    if (!k) return;
    let set = byGame.get(game);
    if (!set) { set = new Set(); byGame.set(game, set); }
    set.add(k);
  };
  if (corroborated instanceof Map) {
    for (const [g, names] of corroborated.entries()) for (const n of (names || [])) add(g, n);
  } else if (corroborated && typeof corroborated === 'object') {
    for (const [g, names] of Object.entries(corroborated)) for (const n of (names || [])) add(g, n);
  }
  for (const b of (Array.isArray(items) ? items : [])) {
    if (!b || !GAME_SET.has(b.game)) continue;
    if (b.kind !== 'banner' || b.bannerType !== 'character' || b.src !== 'official') continue;
    const start = new Date(b.start);
    if (isNaN(start) || !(start > nowDate)) continue;
    for (const f of (b.featured || [])) add(b.game, f);
  }
  return byGame;
}

// Shared Layer 1a detector used by both upcoming.mjs and news.mjs.
// Combines:
//   - Fast path: TITLE_PATTERNS + CHAR_EPITHET_RE (confirmedPlayable: true)
//   - Generic rule: "<series> | <right>" or "<series>: <right>" guarded by >= 1 anti-junk signal:
//       (i) cluster: same (game, series) appears >= 3 distinct names within 72h,
//      (ii) corroborated: name matches wiki/nanoka/future banner,
//     (iii) text: article carries character-introduction keywords or tags.
//     Generic-rule results carry confirmedPlayable: false until a Character Preview / banner arrives.
export function detectOfficialCharacterArticles(articles, {
  due = null,
  now = new Date(),
  maxAgeDays = 90,
  corroborated = null,
  items = [],
  clusterMinNames = CLUSTER_MIN_NAMES,
  clusterWindowHours = CLUSTER_WINDOW_HOURS
} = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const nowDate = now instanceof Date ? now : new Date(now);
  const cutoffMs = +nowDate - maxAgeDays * 864e5;
  const windowMs = clusterWindowHours * 36e5;
  const corrobByGame = buildCorroboratedMap(corroborated, items, nowDate);

  const eligible = [];
  const byGame = new Map();
  for (const a of (Array.isArray(articles) ? articles : [])) {
    if (!a || !GAME_SET.has(a.game)) continue;
    if (dueSet && !dueSet.has(a.game)) continue;
    if (a.date) {
      const ms = +new Date(a.date);
      if (Number.isFinite(ms) && ms < cutoffMs) continue;
    }
    eligible.push(a);
    let arr = byGame.get(a.game);
    if (!arr) { arr = []; byGame.set(a.game, arr); }
    arr.push(a);
  }

  const detections = [];
  const byArticleId = new Map();
  const articleIds = new Set();
  const genericPool = [];
  const seriesGroups = new Map();
  const resolvedArticles = new Set();
  const patternResolvedArticles = new Set();

  // Pass 1: Fast path (profile card in the text, then TITLE_PATTERNS + CHAR_EPITHET_RE)
  for (const a of eligible) {
    // deterministic: "◆ Name: X" + "◆ Vision: Y" / "◆ Constellation: Z" in the post text (English or Vietnamese)
    const card = a.game === 'gi' ? parseProfileCard(a.text) : null; // Vision and Constellation are Genshin terms
    if (card && isValidCharacterName(card.name)) {
      const det = {
        article: a,
        names: [card.name],
        method: 'text',
        signal: 'text',
        confirmedPlayable: true,
        element: card.element,
        version: extractVersion(a.title, a.text, a.viTitle, a.vi)
      };
      detections.push(det);
      resolvedArticles.add(a);
      if (a.id) { byArticleId.set(String(a.id), det); articleIds.add(String(a.id)); }
      continue;
    }
    const fastNames = extractCharacterNamesFromTitle(a.title, a.viTitle);
    if (fastNames.length) {
      const det = {
        article: a,
        names: fastNames,
        method: 'pattern',
        signal: 'pattern',
        confirmedPlayable: true,
        version: extractVersion(a.title, a.text, a.viTitle, a.vi)
      };
      detections.push(det);
      resolvedArticles.add(a);
      patternResolvedArticles.add(a);
      if (a.id) { byArticleId.set(String(a.id), det); articleIds.add(String(a.id)); }
      continue;
    }

    const cand = extractGenericSeriesCandidate(a.title, a.viTitle);
    if (cand && cand.names.length) {
      const entry = { article: a, ...cand, ms: Date.parse(a.date || ''), inCluster: false };
      genericPool.push(entry);
      const gk = `${a.game}:${cand.seriesKey}`;
      let grp = seriesGroups.get(gk);
      if (!grp) { grp = []; seriesGroups.set(gk, grp); }
      grp.push(entry);
    }
  }

  // Signal (i): same (game, seriesKey) has >= clusterMinNames distinct character names within clusterWindowHours
  const clusterVersionByGroup = new Map();
  for (const [gk, grp] of seriesGroups.entries()) {
    const dated = grp.filter(e => Number.isFinite(e.ms)).sort((x, y) => x.ms - y.ms);
    if (dated.length < clusterMinNames) continue;
    const clusterMembers = new Set();
    let left = 0;
    for (let right = 0; right < dated.length; right++) {
      while (dated[right].ms - dated[left].ms > windowMs) left++;
      const distinct = new Set();
      for (let k = left; k <= right; k++) {
        for (const n of dated[k].names) distinct.add(normUpcomingName(n));
      }
      if (distinct.size >= clusterMinNames) {
        for (let k = left; k <= right; k++) {
          dated[k].inCluster = true;
          clusterMembers.add(dated[k]);
        }
      }
    }
    if (clusterMembers.size) {
      const game = dated[0].article.game;
      const inferredVer = inferClusterVersion([...clusterMembers], byGame.get(game) || []);
      if (inferredVer) clusterVersionByGroup.set(gk, inferredVer);
    }
  }

  // Pass 2: Evaluate Signals (i) cluster, (ii) corroborated, (iii) character text/tag signal
  for (const entry of genericPool) {
    const a = entry.article;
    const corrobSet = corrobByGame.get(a.game);
    const corrobNames = corrobSet
      ? entry.names.filter(n => corrobSet.has(normUpcomingName(n)))
      : [];
    const hasCorrob = corrobNames.length > 0;
    const hasText = hasCharacterTextSignal(a);

    if (!entry.inCluster && !hasCorrob && !hasText) continue;

    const acceptedNames = (entry.inCluster || hasText) ? entry.names : corrobNames;
    const signal = entry.inCluster ? 'cluster' : hasCorrob ? 'corroborated' : 'text';
    const gk = `${a.game}:${entry.seriesKey}`;
    const version = extractVersion(a.title, a.text, a.viTitle, a.vi)
      || (entry.inCluster ? clusterVersionByGroup.get(gk) : undefined);

    const det = {
      article: a,
      names: acceptedNames,
      method: 'generic',
      signal,
      series: entry.series,
      confirmedPlayable: false,
      version
    };
    detections.push(det);
    resolvedArticles.add(a);
    if (a.id) { byArticleId.set(String(a.id), det); articleIds.add(String(a.id)); }
  }

  // Remaining unresolved articles carrying character hints (candidates for Layer 1b AI fallback)
  const unresolvedHints = eligible.filter(a => !resolvedArticles.has(a) && hasOfficialAiHint(a));
  const unresolvedHintSet = new Set(unresolvedHints);

  // Per-article coverage metadata for safe stale-entry pruning in mergeUpcoming
  const crawledArticleUrls = new Map();
  for (const a of eligible) {
    if (!isHttpUrl(a.url)) continue;
    const url = a.url.trim();
    const hasTitle = Boolean(String(a.title || '').trim() || String(a.viTitle || '').trim());
    const hasText = hasReadableArticleText(a);
    const needsAi = unresolvedHintSet.has(a);
    const resolvedByTitle = patternResolvedArticles.has(a);
    const next = {
      title: hasTitle,
      text: hasText,
      needsAi,
      ai: false,
      full: hasText && !needsAi,
      resolvedByTitle
    };
    let map = crawledArticleUrls.get(a.game);
    if (!map) { map = new Map(); crawledArticleUrls.set(a.game, map); }
    const prev = map.get(url);
    map.set(url, prev ? {
      title: Boolean(prev.title || next.title),
      text: Boolean(prev.text || next.text),
      needsAi: Boolean(prev.needsAi && next.needsAi),
      ai: Boolean(prev.ai || next.ai),
      full: Boolean(prev.full || next.full),
      resolvedByTitle: Boolean(prev.resolvedByTitle || next.resolvedByTitle)
    } : next);
  }

  return { detections, byArticleId, articleIds, unresolvedHints, crawledArticleUrls };
}

function extractRarity(title) {
  const s = String(title || '');
  if (/\b(?:5-?star|5★)\b|5\s*sao/i.test(s)) return '5★';
  if (/\b(?:4-?star|4★)\b|4\s*sao/i.test(s)) return '4★';
  if (/\bs-?rank\b|cấp\s*s\b/i.test(s)) return 'S-Rank';
  if (/\ba-?rank\b|cấp\s*a\b/i.test(s)) return 'A-Rank';
  return undefined;
}

const ddVN = iso => {
  const d = new Date(iso);
  if (isNaN(d)) return '';
  const vn = isoVN(d);
  return `${vn.slice(8, 10)}/${vn.slice(5, 7)}`;
};

function buildOfficialRecords(detections, nowDate) {
  const nowIso = isoVN(nowDate);
  const byKey = new Map();

  for (const det of detections) {
    const a = det.article;
    const names = det.names || [];
    if (!a || !names.length) continue;

    const version = det.version || extractVersion(a.title, a.text, a.viTitle, a.vi);
    const rarity = names.length === 1 ? extractRarity(`${a.title || ''} ${a.viTitle || ''}`) : undefined;
    const seenAt = a.date && !isNaN(new Date(a.date)) ? isoVN(new Date(a.date)) : nowIso;
    const url = isHttpUrl(a.url) ? a.url.trim() : '';
    const coverImg = names.length === 1 && isHttpUrl(a.img) ? a.img.trim() : undefined;
    const cardImg = names.length === 1 && isHttpUrl(a.cardImg) ? a.cardImg.trim() : undefined;
    const sourceName = String(a.source || 'Thông báo chính thức').trim();
    const via = det.method === 'ai' || det.signal === 'ai'
      ? 'ai'
      : det.signal === 'text'
        ? 'text'
        : 'title';

    for (const name of names) {
      const rec = {
        id: upcomingId(a.game, name),
        game: a.game,
        name,
        status: 'official',
        src: 'official',
        via,
        sourceName,
        sources: [sourceName],
        url,
        when: version ? `Phiên bản ${version}` : 'Đã công bố chính thức',
        note: `Công bố qua bài "${a.viTitle || a.title}"`,
        confirmedPlayable: Boolean(det.confirmedPlayable),
        firstSeen: seenAt,
        updatedAt: nowIso
      };
      if (seenAt !== nowIso) rec.announcedAt = seenAt;
      if (version) rec.version = version;
      if (rarity) rec.rarity = rarity;
      if (det.element) rec.element = det.element;
      if (cardImg) { rec.imgSrc = cardImg; rec.imgFile = 'OfficialCard'; }
      else if (coverImg) { rec.imgSrc = coverImg; rec.imgFile = 'ArticleCard'; }

      const key = `${a.game}:${normUpcomingName(name)}`;
      const prev = byKey.get(key);
      if (!prev) {
        byKey.set(key, rec);
      } else {
        const prevMs = Date.parse(prev.firstSeen || '');
        const curMs = Date.parse(rec.firstSeen || '');
        const firstSeen = (Number.isFinite(prevMs) && Number.isFinite(curMs))
          ? (prevMs <= curMs ? prev.firstSeen : rec.firstSeen)
          : (prev.firstSeen || rec.firstSeen);
        const upgrade = rec.confirmedPlayable && !prev.confirmedPlayable;
        const primary = upgrade ? rec : prev;
        const secondary = upgrade ? prev : rec;
        const merged = {
          ...secondary,
          ...primary,
          confirmedPlayable: Boolean(prev.confirmedPlayable || rec.confirmedPlayable),
          version: primary.version || secondary.version,
          when: (primary.version || secondary.version) ? `Phiên bản ${primary.version || secondary.version}` : (primary.when || secondary.when),
          rarity: primary.rarity || secondary.rarity,
          imgSrc: primary.imgSrc || secondary.imgSrc,
          imgFile: primary.imgSrc ? primary.imgFile : secondary.imgFile,
          sources: uniq([...(prev.sources || []), ...(rec.sources || [])]),
          firstSeen
        };
        const announced = [prev.announcedAt, rec.announcedAt].filter(Boolean).sort()[0];
        if (announced) merged.announcedAt = announced;
        if (!merged.version) delete merged.version;
        if (!merged.rarity) delete merged.rarity;
        if (!merged.imgSrc) { delete merged.imgSrc; delete merged.imgFile; }
        byKey.set(key, merged);
      }
    }
  }

  return [...byKey.values()];
}

// Layer 1a: Official announcements / drip / preview / showcase / generic series posts already crawled into `articles`.
export function upcomingFromArticles(articles, {
  due = null,
  now = new Date(),
  maxAgeDays = 90,
  corroborated = null,
  items = [],
  released = null
} = {}) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const { detections } = detectOfficialCharacterArticles(articles, {
    due,
    now: nowDate,
    maxAgeDays,
    corroborated,
    items
  });
  const records = buildOfficialRecords(detections, nowDate);
  return filterReleasedUpcoming(records, { items, released, now: nowDate });
}

// Layer 1b: Future official character banners (start > now) for every game that has them.
// Reruns of already-released characters (from running/past banners or `released`) are excluded.
export function upcomingFromFutureBanners(items, { due = null, now = new Date(), released = null, includeProtagonists = true } = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowIso = isoVN(nowDate);
  const releasedByGame = buildReleasedMap({ items, released, now: nowDate, includeProtagonists });
  const out = [];

  for (const b of (Array.isArray(items) ? items : [])) {
    if (!b || !GAME_SET.has(b.game)) continue;
    if (dueSet && !dueSet.has(b.game)) continue;
    if (b.kind !== 'banner' || b.bannerType !== 'character' || b.src !== 'official') continue;
    const start = new Date(b.start);
    if (isNaN(start) || !(start > nowDate)) continue;

    const version = b.warpVer || (String(b.note || '').match(/\b(\d+\.\d+)\b/) || [])[1] || undefined;
    const url = isHttpUrl(b.url) ? b.url.trim() : '';
    const when = `Banner ${version ? 'phiên bản ' + version : 'sắp mở'}, từ ${ddVN(b.start)}`;

    for (const rawName of (b.featured || [])) {
      const name = String(rawName || '').trim();
      if (!isValidCharacterName(name)) continue;
      if (isReleasedCharacter(b.game, name, releasedByGame)) continue;
      const rec = {
        id: upcomingId(b.game, name),
        game: b.game,
        name,
        status: 'official',
        src: 'official',
        sourceName: 'Thông báo banner chính thức',
        sources: ['Thông báo banner chính thức'],
        url,
        date: b.start,
        when,
        note: 'Banner đã công bố trên thông báo chính thức.',
        confirmedPlayable: true,
        firstSeen: nowIso,
        updatedAt: nowIso
      };
      if (version) rec.version = version;
      out.push(rec);
    }
  }
  return out;
}

const WIKI_SKIP_TITLE_RE = /^(?:List of\b|Upcoming\b|Category:|Template:|User:|File:|Talk:|Help:|Module:|MediaWiki:|Portal:)|\/|\((?:Disambiguation|NPC|Boss|Enemy|Faction|Location|Quest|Event|Weapon|Item)\)|\b(?:Characters|Agents|Resonators|NPCs?|Enemies|Bosses|Factions?|Locations?|Playable|Unplayable|Gallery|Timeline|Disambiguation)\b/i;

export function isVariantName(name) {
  return /[•·]|\b(?:sp|alter|variant)\b/i.test(String(name || ''));
}

// Builds Map<game, Set<normUpcomingName>> of already-released characters from:
//   1. running/past official character banners in `items` (featured + fourStar),
//   2. external released lists (e.g. nanoka character.json entries with release < now),
//   3. launch protagonists (base page only; variants like "X • Y" stay separate).
export function buildReleasedMap({ items = [], released = null, now = new Date(), includeProtagonists = true } = {}) {
  const nowMs = now instanceof Date ? +now : +new Date(now);
  const byGame = new Map();
  const add = (game, rawName) => {
    if (!game) return;
    const k = normUpcomingName(rawName);
    if (!k) return;
    let set = byGame.get(game);
    if (!set) { set = new Set(); byGame.set(game, set); }
    set.add(k);
  };

  if (includeProtagonists) {
    for (const [game, names] of Object.entries(LAUNCH_PROTAGONISTS)) {
      for (const n of names) add(game, n);
    }
  }

  for (const i of (Array.isArray(items) ? items : [])) {
    if (!i || i.kind !== 'banner' || i.src !== 'official' || i.predicted) continue;
    if (i.bannerType && i.bannerType !== 'character') continue;
    const st = Date.parse(i.start);
    if (!Number.isFinite(st) || st > nowMs) continue;
    for (const f of (i.featured || [])) add(i.game, f);
    for (const f of (i.fourStar || [])) add(i.game, f);
  }

  if (released instanceof Map) {
    for (const [game, names] of released.entries()) {
      for (const n of (names || [])) add(game, n);
    }
  } else if (released && typeof released === 'object') {
    for (const [game, names] of Object.entries(released)) {
      for (const n of (names || [])) add(game, n);
    }
  }

  return byGame;
}

// Banners leave the feed soon after they end, so released names are also stored (state.json),
// newest last, bounded per game.
export const RELEASED_MEMORY = 600;
export function rememberReleased(stored, { items = [], released = null, now = new Date() } = {}) {
  const out = { ...(stored || {}) };
  for (const [game, set] of buildReleasedMap({ items, released, now, includeProtagonists: false })) {
    out[game] = [...(out[game] || []).filter(n => !set.has(n)), ...set].slice(-RELEASED_MEMORY);
  }
  return out;
}

// Name part after the dash of a Kuro-style "<Epithet>—<Name>" entry (same split rule as cleanSingleSegment), or ''.
function dashTailName(name) {
  const parts = String(name || '').split(/\s*[—–]\s*|\s+-\s+/).filter(Boolean);
  return parts.length >= 2 ? parts[parts.length - 1].trim() : '';
}

export function isReleasedCharacter(game, name, releasedByGame) {
  if (!releasedByGame) return false;
  const set = releasedByGame.get(game);
  if (!set || !set.size) return false;
  const exact = normUpcomingName(name);
  if (exact && set.has(exact)) return true;
  if (!isVariantName(name)) {
    const base = normUpcomingName(String(name || '').replace(/\s*\([^)]*\)/g, ''));
    if (base && set.has(base)) return true;
    // Stale "<Epithet>—<Name>" entries (old reruns of Kuro review titles) match by their clean name.
    const tail = normUpcomingName(dashTailName(name));
    if (tail && set.has(tail)) return true;
  }
  return false;
}

export function filterReleasedUpcoming(list, { items = [], released = null, now = new Date(), includeProtagonists = true } = {}) {
  const releasedByGame = buildReleasedMap({ items, released, now, includeProtagonists });
  return (Array.isArray(list) ? list : []).filter(u => u && !isReleasedCharacter(u.game, u.name, releasedByGame));
}

async function fetchWikiIcons(host, iconPairs, { fetchJson, timeout }) {
  const out = new Map();
  if (!iconPairs.length) return out;
  const titles = iconPairs.map(([, fileTitle]) => fileTitle);
  const url = `https://${host}/api.php?action=query&titles=${encodeURIComponent(titles.join('|'))}&prop=imageinfo&iiprop=url&format=json`;
  const data = await fetchJson(url, { timeout, tries: 2, headers: { 'User-Agent': RADAR_UA } });
  const pages = Object.values(data?.query?.pages || {});
  const byFileKey = new Map();
  for (const p of pages) {
    const imgUrl = p?.imageinfo?.[0]?.url;
    if (!p?.title || !isHttpUrl(imgUrl)) continue;
    byFileKey.set(String(p.title).replace(/_/g, ' ').toLowerCase(), { url: imgUrl.trim(), file: String(p.title) });
  }
  for (const [cleanName, fileTitle] of iconPairs) {
    const hit = byFileKey.get(String(fileTitle).replace(/_/g, ' ').toLowerCase());
    if (hit) out.set(cleanName, hit);
  }
  return out;
}

// Layer 2: MediaWiki Category:Upcoming_* (timeout-bounded, error-isolated).
export async function crawlWikiUpcoming({
  due = null,
  now = new Date(),
  config = WIKI_UPCOMING_CONFIG,
  enabled = true,
  items = [],
  released = null,
  includeProtagonists = true,
  fetchJson = (url, opts) => http(url, opts),
  timeout = 12000
} = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowIso = isoVN(nowDate);
  const releasedByGame = buildReleasedMap({ items, released, now: nowDate, includeProtagonists });
  const upcoming = [];
  const errors = [];
  const checked = [];
  const rawNamesByGame = new Map();

  if (!enabled) return { upcoming, errors, checked, rawNamesByGame };

  for (const [game, cfg] of Object.entries(config || {})) {
    if (!GAME_SET.has(game) || !cfg || !cfg.enabled) continue;
    if (dueSet && !dueSet.has(game)) continue;
    checked.push(game);
    const apiUrl = `https://${cfg.host}/api.php?action=query&list=categorymembers&cmtitle=${encodeURIComponent(cfg.category)}&cmnamespace=0&cmlimit=50&format=json`;
    try {
      const data = await fetchJson(apiUrl, { timeout, tries: 2, headers: { 'User-Agent': RADAR_UA } });
      const members = data?.query?.categorymembers || [];
      const gameRecs = [];
      const rawNames = [];
      for (const m of members) {
        const title = String(m?.title || '').trim();
        if (!title || WIKI_SKIP_TITLE_RE.test(title)) continue;
        const cleanName = title.replace(/\s*\((?:Character|Playable|Agent|Resonator)\)\s*$/i, '').trim();
        if (!isValidCharacterName(cleanName)) continue;
        rawNames.push(cleanName);
        if (isReleasedCharacter(game, cleanName, releasedByGame)) continue;
        const wikiUrl = `https://${cfg.host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
        const srcName = cfg.sourceName || `${cfg.host}`;
        gameRecs.push({
          id: upcomingId(game, cleanName),
          game,
          name: cleanName,
          status: 'beta',
          src: 'wiki',
          sourceName: srcName,
          sources: [srcName],
          url: wikiUrl,
          wiki: wikiUrl,
          when: 'Sắp ra mắt',
          firstSeen: nowIso,
          updatedAt: nowIso
        });
      }
      if (rawNames.length) rawNamesByGame.set(game, rawNames);

      if (typeof cfg.iconFile === 'function' && gameRecs.length) {
        try {
          const pairs = gameRecs.map(r => [r.name, cfg.iconFile(r.name)]).filter(([, f]) => !!f);
          const icons = await fetchWikiIcons(cfg.host, pairs, { fetchJson, timeout });
          for (const rec of gameRecs) {
            const ic = icons.get(rec.name);
            if (ic) {
              rec.imgSrc = ic.url;
              rec.referer = `https://${cfg.host}/`;
              rec.imgFile = ic.file;
            }
          }
        } catch {
          // Icon fetch is best-effort; omit images on failure without breaking the wiki crawl.
        }
      }

      upcoming.push(...gameRecs);
    } catch (e) {
      errors.push(`wiki ${game} (${cfg.host}): ${e.message}`);
    }
  }

  return { upcoming, errors, checked, rawNamesByGame };
}

function mergeCorroboratedSources(corroborated, rawWikiNames) {
  const out = new Map();
  const add = (game, names) => {
    if (!game || !names) return;
    let arr = out.get(game);
    if (!arr) { arr = []; out.set(game, arr); }
    for (const n of names) if (n) arr.push(n);
  };
  if (corroborated instanceof Map) {
    for (const [g, names] of corroborated.entries()) add(g, names);
  } else if (corroborated && typeof corroborated === 'object') {
    for (const [g, names] of Object.entries(corroborated)) add(g, names);
  }
  if (rawWikiNames instanceof Map) {
    for (const [g, names] of rawWikiNames.entries()) add(g, names);
  } else if (rawWikiNames && typeof rawWikiNames === 'object') {
    for (const [g, names] of Object.entries(rawWikiNames)) add(g, names);
  }
  return out;
}

// Unified entrypoint for crawler/run.mjs: runs only for due games, never throws on wiki or AI failure.
export async function crawlUpcoming({
  due = null,
  articles = [],
  items = [],
  released = null,
  corroborated = null,
  wikiEnabled = true,
  wikiResult = null,
  aiCache = null,
  aiEnabled = false,
  aiMaxAgeDays = 30,
  ask,
  aiReady,
  now = new Date(),
  config = WIKI_UPCOMING_CONFIG,
  fetchJson,
  timeout = 12000
} = {}) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const wiki = wikiResult || await crawlWikiUpcoming({
    due,
    now: nowDate,
    config,
    enabled: wikiEnabled,
    items,
    released,
    ...(fetchJson ? { fetchJson } : {}),
    timeout
  });

  const corrobMap = mergeCorroboratedSources(corroborated, wiki.rawNamesByGame);
  const detected = detectOfficialCharacterArticles(articles, {
    due,
    now: nowDate,
    corroborated: corrobMap,
    items
  });

  const allDetections = [...detected.detections];
  const characterArticleIds = new Set(detected.articleIds);
  const errors = [...(wiki.errors || [])];
  let aiCalls = 0;

  // Layer 1b: batched Haiku fallback (<= 1 call/game/run, cached by postId) for unresolved official hints
  if (aiEnabled && aiCache && detected.unresolvedHints.length) {
    const aiCutoffMs = +nowDate - aiMaxAgeDays * 864e5;
    const hintsByGame = new Map();
    const articleById = new Map();
    for (const a of detected.unresolvedHints) {
      if (!a?.id) continue;
      if (a.date) {
        const ms = Date.parse(a.date);
        if (Number.isFinite(ms) && ms < aiCutoffMs) continue;
      }
      const id = String(a.id).trim();
      articleById.set(id, a);
      let arr = hintsByGame.get(a.game);
      if (!arr) { arr = []; hintsByGame.set(a.game, arr); }
      arr.push(a);
    }

    for (const [game, posts] of hintsByGame.entries()) {
      const res = await extractOfficialCharFallback({
        game,
        posts,
        cache: aiCache,
        now: nowDate,
        ...(ask ? { ask } : {}),
        ...(aiReady ? { aiReady } : {})
      });
      aiCalls += res.aiCalls || 0;
      if (!res.ok) {
        errors.push(`official AI ${game}: ${res.error || 'lỗi trích xuất'}`);
      }
      const processedSet = new Set(res.processedIds || []);
      const gameCrawled = detected.crawledArticleUrls.get(game);
      for (const post of posts) {
        const id = String(post.id).trim();
        const hasValidCache = readOfficialCharCache(aiCache[`offchar:${game}:${id}`]) !== null;
        if (processedSet.has(id) || hasValidCache) {
          const info = isHttpUrl(post.url) ? gameCrawled?.get(post.url.trim()) : null;
          if (info) {
            info.ai = true;
            info.full = Boolean(info.text);
          }
        }
      }
      for (const entry of (res.entries || [])) {
        const article = articleById.get(entry.postId);
        if (!article || !entry.names?.length) continue;
        characterArticleIds.add(entry.postId);
        allDetections.push({
          article,
          names: entry.names,
          method: 'ai',
          signal: 'ai',
          confirmedPlayable: entry.playable === true,
          version: extractVersion(article.title, article.text, article.viTitle, article.vi)
        });
      }
    }
  }

  const fromArticles = filterReleasedUpcoming(buildOfficialRecords(allDetections, nowDate), {
    items,
    released,
    now: nowDate
  });
  const fromBanners = upcomingFromFutureBanners(items, { due, now: nowDate, released });
  const wikiUpcoming = filterReleasedUpcoming(wiki.upcoming || [], {
    items,
    released,
    now: nowDate
  });
  const upcoming = [...fromArticles, ...fromBanners, ...wikiUpcoming];
  const note = `bài ${fromArticles.length}${aiCalls ? ` (${aiCalls} lượt AI)` : ''}, banner ${fromBanners.length}, wiki ${wikiUpcoming.length}${errors.length ? ` (${errors.length} lỗi)` : ''}`;
  return {
    upcoming,
    wikiUpcoming,
    rawWikiNames: wiki.rawNamesByGame || new Map(),
    crawledArticleUrls: detected.crawledArticleUrls,
    errors,
    checkedWikis: wiki.checked || [],
    characterArticleIds,
    aiCalls,
    note
  };
}
