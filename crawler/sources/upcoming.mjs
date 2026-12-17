// Upcoming characters crawler:
// Layer 1 (official, 0 extra requests): extracts announced characters from already-crawled
//   articles (HoYoLAB / Kuro / in-game notices) and future official character banners.
// Layer 2 (wiki): queries MediaWiki Category:Upcoming_Characters (1 request/game, timeout-bounded,
//   error-isolated). Only wikis verified from GitHub Actions (reports/source-spike/report.md) are
//   enabled by default; unverified wikis stay disabled with a clear note.
import { http, isoVN, uniq } from '../lib/util.mjs';
import { classifyNews } from './news.mjs';

export const UPCOMING_GAMES = ['gi', 'zzz', 'hsr', 'ww', 'pp'];
const GAME_SET = new Set(UPCOMING_GAMES);

export const WIKI_UPCOMING_CONFIG = {
  gi: {
    enabled: true, // đã kiểm chứng OK từ GitHub Actions (reports/source-spike/report.md: wiki-gi-upcoming)
    host: 'genshin-impact.fandom.com',
    category: 'Category:Upcoming_Characters',
    sourceName: 'Genshin Impact Wiki'
  },
  hsr: {
    enabled: false, // chưa kiểm chứng
    host: 'honkai-star-rail.fandom.com',
    category: 'Category:Upcoming_Characters',
    sourceName: 'Honkai: Star Rail Wiki'
  },
  zzz: {
    enabled: false, // chưa kiểm chứng
    host: 'zenless-zone-zero.fandom.com',
    category: 'Category:Upcoming_Agents',
    sourceName: 'Zenless Zone Zero Wiki'
  },
  ww: {
    enabled: false, // chưa kiểm chứng
    host: 'wutheringwaves.fandom.com',
    category: 'Category:Upcoming_Resonators',
    sourceName: 'Wuthering Waves Wiki'
  },
  pp: {
    enabled: false, // chưa kiểm chứng
    host: 'petit-planet.fandom.com',
    category: 'Category:Upcoming_Characters',
    sourceName: 'Petit Planet Wiki'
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

const NON_CHAR_WORD_RE = /\b(?:Genshin|Honkai|Zenless|Wuthering|Identity|Petit|Teamfight|TFT|HoYoLAB|HoYoFair|Kuro|Riot|PlayStation|Xbox|Steam|Mobile|Cloud|Discord|Twitch|YouTube|Amazon|Instagram|Version|Patch|Update|Event|Notice|Guide|Dev|Developer|Special|Program|Season|Set|Livestream|Trailer|Teaser|Preview|Announcement|Roadmap|Collab|Anniversary|Concert|Tournament|Championship|Main|Story|Archon|Trailblaze|New|Upcoming|Limited|Official|Global|Closed|Open|Beta|Server|Client|Launcher|Summer|Winter|Spring|Autumn|Soundtrack|Album|Music|OST|World|Region|Area|Map|Mode|System|Feature|Gameplay|Combat|Quest|Mission|Chapter|Festival|Carnival|Expo|Report|Summary|Recap|Highlights|Notes|Letter|Diary|Chronicle|Archive|Collection|Series|Journey|Travel|Awards|Cup|League|Finals|Schedule|Calendar|Content|Overview|Details|Weapon|Outfit|Skin|Costume|Cosmetic|Banner|Rerun|Tour|Warp|Wish|Convene|Channel|Phase|Part|Stage|Trial|Shop|Store|Pack|Reward|Rewards|Bonus|Check|All|More|News|Info|Tutorial|Tool|Market|Hotline|Feedback|Phiên|Bản|Cập|Nhật|Sự|Kiện|Thông|Báo|Hướng|Dẫn|Lịch|Tổng|Quan|Chi|Tiết|Giới|Thiệu|Ghi|Chú|Chương|Trình|Phát|Sóng|Kỷ|Niệm|Hợp|Tác|Giải|Đấu|Chế|Độ|Hệ|Thống|Nội|Dung)\b/i;

const TRAILING_NOISE_RE = /\b(?:rerun|re-run|banner|tour|story|trailer|event)\s*$/i;

const META_PAREN_RE = /\s*\(([^()]{1,40})\)\s*$/;
const META_WORD_RE = /\b(?:pyro|hydro|anemo|electro|dendro|cryo|geo|physical|fire|ice|lightning|wind|quantum|imaginary|ether|spectro|havoc|aero|fusion|glacio|5-?star|4-?star|5★|4★|s-?rank|a-?rank|sword|claymore|polearm|bow|catalyst|broadblade|gauntlets|pistols|rectifier|destruction|hunt|erudition|harmony|nihility|preservation|abundance|remembrance|attack|stun|anomaly|support|defense|rupture)\b/i;

export function isValidCharacterName(raw) {
  const s = String(raw || '').trim();
  if (!s || s.length < 2 || s.length > 36) return false;
  if (!/^[A-ZÀ-Ỹ]/.test(s)) return false;
  if (/\d\.\d|\bV\d/i.test(s)) return false;
  if (/^\d+$/.test(s)) return false;
  if (/[!?@#$%^*=+<>{}[\]\\]/.test(s)) return false;
  const words = s.split(/[\s•·:–—-]+/).filter(Boolean);
  if (words.length < 1 || words.length > 4) return false;
  if (NON_CHAR_WORD_RE.test(s)) return false;
  return true;
}

function cleanSingleSegment(raw, { isReview = false } = {}) {
  let s = String(raw || '').trim();
  // Remove trailing game branding
  s = s.replace(TRAILING_BRAND_RE, '').trim();
  // Unwrap outer matching quotes or brackets
  if (/^["“'\[].+["”'\]]$/.test(s)) {
    const first = s[0], last = s[s.length - 1];
    if ((first === '"' && last === '"') || (first === '“' && last === '”') || (first === "'" && last === "'") || (first === '[' && last === ']')) {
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

  // Handle "<Epithet> — <Name>" (especially Kuro Resonator Review) vs "<Name> —/- <Epithet>"
  const dashParts = s.split(/\s+[—–-]\s+/);
  if (dashParts.length >= 2) {
    const left = dashParts[0].trim();
    const right = dashParts[dashParts.length - 1].trim();
    const leftLooksEpithet = isReview || /'s\b|s'\b|\b(?:of|the|in|from|under|beyond|for)\b/i.test(left) || left.split(/\s+/).length >= 3;
    const rightWordCount = right.split(/\s+/).length;
    if (leftLooksEpithet && rightWordCount >= 1 && rightWordCount <= 3) s = right;
    else s = left;
  }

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

  // Strip leading role/rarity/element descriptors ("New 5-Star Resonator Brant" -> "Brant")
  s = s.replace(LEADING_DESC_RE, '').trim();
  // Strip trailing metadata parentheticals like "(Cryo)" or "(S-Rank)"
  const paren = s.match(META_PAREN_RE);
  if (paren && META_WORD_RE.test(paren[1])) s = s.slice(0, paren.index).trim();
  // Trim lingering edge punctuation
  s = s.replace(/^[\s"'“”‘’()\[\]:;,.—–-]+|[\s"'“”‘’()\[\]:;,.—–!?.]+$/g, '').trim();
  return s;
}

function splitCandidateList(text, opts = {}) {
  const cleanedWhole = String(text || '').replace(TRAILING_BRAND_RE, '').trim();
  if (!cleanedWhole) return [];

  // Strip leading descriptor before splitting lists ("New 5-Star Characters: A, B & C")
  const stripped = cleanedWhole.replace(LEADING_DESC_RE, '').trim();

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
  const cls = classifyNews({ title: t, viTitle: vt });
  if (!cls.keep) return [];
  if (NON_UPCOMING_RE.test(combined)) return [];

  // Try English title first (canonical character names for wiki portraits & banner matching), then Vietnamese
  for (const candidate of [t, vt].filter(Boolean)) {
    const stripped = candidate.replace(TRAILING_BRAND_RE, '').trim();
    if (TRAILING_NOISE_RE.test(stripped.replace(/[\s"'“”‘’()\[\]!?.]+$/, ''))) continue;
    for (const { kind, re } of TITLE_PATTERNS) {
      const m = stripped.match(re);
      if (!m || !m[1]) continue;
      if (kind === 'introducing' && /^(?:the\s+)?(?:new\s+)?(?:version|patch|set|season|update|event|mode|system|feature|map|region|gameplay|story|chapter|quest|tool|store|banner|convene|warp|wish|weapon|outfit|skin|light\s*cone|w-?engine)\b/i.test(m[1].trim())) {
        continue;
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

function extractVersion(title, text = '') {
  const m = String(title || '').match(/\b(?:Version|Ver\.?|Phiên\s*Bản|V)\s*(\d+\.\d+)\b/i)
    || String(text || '').slice(0, 300).match(/\b(?:Version|Phiên\s*Bản)\s*(\d+\.\d+)\b/i);
  return m ? m[1] : undefined;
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

// Layer 1a: Official announcements / drip / preview / showcase posts already crawled into `articles`.
export function upcomingFromArticles(articles, { due = null, now = new Date(), maxAgeDays = 90 } = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowIso = isoVN(nowDate);
  const cutoffMs = +nowDate - maxAgeDays * 864e5;
  const out = [];

  for (const a of (Array.isArray(articles) ? articles : [])) {
    if (!a || !GAME_SET.has(a.game)) continue;
    if (dueSet && !dueSet.has(a.game)) continue;
    if (a.date) {
      const ms = +new Date(a.date);
      if (Number.isFinite(ms) && ms < cutoffMs) continue;
    }

    const names = extractCharacterNamesFromTitle(a.title, a.viTitle);
    if (!names.length) continue;

    const version = extractVersion(a.title, a.text);
    const rarity = names.length === 1 ? extractRarity(`${a.title || ''} ${a.viTitle || ''}`) : undefined;
    const seenAt = a.date && !isNaN(new Date(a.date)) ? isoVN(new Date(a.date)) : nowIso;
    const url = isHttpUrl(a.url) ? a.url.trim() : '';
    const imgSrc = names.length === 1 && isHttpUrl(a.img) ? a.img.trim() : undefined;
    const sourceName = String(a.source || 'Thông báo chính thức').trim();

    for (const name of names) {
      const rec = {
        id: upcomingId(a.game, name),
        game: a.game,
        name,
        status: 'official',
        src: 'official',
        sourceName,
        url,
        when: version ? `Phiên bản ${version}` : 'Đã công bố chính thức',
        note: `Công bố qua bài "${a.viTitle || a.title}"`,
        firstSeen: seenAt,
        updatedAt: nowIso
      };
      if (version) rec.version = version;
      if (rarity) rec.rarity = rarity;
      if (imgSrc) { rec.imgSrc = imgSrc; rec.imgFile = 'ArticleCard'; }
      out.push(rec);
    }
  }
  return out;
}

// Layer 1b: Future official character banners (start > now) for every game that has them.
export function upcomingFromFutureBanners(items, { due = null, now = new Date() } = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowIso = isoVN(nowDate);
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
      const rec = {
        id: upcomingId(b.game, name),
        game: b.game,
        name,
        status: 'official',
        src: 'official',
        sourceName: 'Thông báo banner chính thức',
        url,
        date: b.start,
        when,
        note: 'Banner đã công bố trên thông báo chính thức.',
        firstSeen: nowIso,
        updatedAt: nowIso
      };
      if (version) rec.version = version;
      out.push(rec);
    }
  }
  return out;
}

const WIKI_SKIP_TITLE_RE = /^(?:List of\b|Upcoming\b|Category:|Template:|User:|File:|Talk:|Help:|Module:|MediaWiki:|Portal:)|\/|\(Disambiguation\)/i;

// Layer 2: MediaWiki Category:Upcoming_Characters (1 request/game, timeout-bounded, error-isolated).
export async function crawlWikiUpcoming({
  due = null,
  now = new Date(),
  config = WIKI_UPCOMING_CONFIG,
  fetchJson = (url, opts) => http(url, opts),
  timeout = 12000
} = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowIso = isoVN(nowDate);
  const upcoming = [];
  const errors = [];
  const checked = [];

  for (const [game, cfg] of Object.entries(config || {})) {
    if (!GAME_SET.has(game) || !cfg || !cfg.enabled) continue;
    if (dueSet && !dueSet.has(game)) continue;
    checked.push(game);
    const apiUrl = `https://${cfg.host}/api.php?action=query&list=categorymembers&cmtitle=${encodeURIComponent(cfg.category)}&cmnamespace=0&cmlimit=50&format=json`;
    try {
      const data = await fetchJson(apiUrl, { timeout, tries: 2 });
      const members = data?.query?.categorymembers || [];
      for (const m of members) {
        const title = String(m?.title || '').trim();
        if (!title || WIKI_SKIP_TITLE_RE.test(title)) continue;
        const cleanName = title.replace(/\s*\((?:Character|Playable|Agent|Resonator)\)\s*$/i, '').trim();
        if (!isValidCharacterName(cleanName)) continue;
        const wikiUrl = `https://${cfg.host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`;
        upcoming.push({
          id: upcomingId(game, cleanName),
          game,
          name: cleanName,
          status: 'beta',
          src: 'wiki',
          sourceName: cfg.sourceName || `${cfg.host}`,
          url: wikiUrl,
          wiki: wikiUrl,
          when: 'Sắp ra mắt',
          firstSeen: nowIso,
          updatedAt: nowIso
        });
      }
    } catch (e) {
      errors.push(`wiki ${game} (${cfg.host}): ${e.message}`);
    }
  }

  return { upcoming, errors, checked };
}

// Unified entrypoint for crawler/run.mjs: runs only for due games, never throws on wiki failure.
export async function crawlUpcoming({
  due = null,
  articles = [],
  items = [],
  now = new Date(),
  config = WIKI_UPCOMING_CONFIG,
  fetchJson,
  timeout = 12000
} = {}) {
  const fromArticles = upcomingFromArticles(articles, { due, now });
  const fromBanners = upcomingFromFutureBanners(items, { due, now });
  const wiki = await crawlWikiUpcoming({
    due,
    now,
    config,
    ...(fetchJson ? { fetchJson } : {}),
    timeout
  });
  const upcoming = [...fromArticles, ...fromBanners, ...wiki.upcoming];
  const note = `bài ${fromArticles.length}, banner ${fromBanners.length}, wiki ${wiki.upcoming.length}${wiki.errors.length ? ` (${wiki.errors.length} lỗi wiki)` : ''}`;
  return { upcoming, errors: wiki.errors, checkedWikis: wiki.checked, note };
}
