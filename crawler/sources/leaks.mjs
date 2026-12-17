// Community & datamine upcoming-character leak sources:
//   1. Fandom wikis (enabled/controlled via LEAK_SOURCES.wiki + WIKI_UPCOMING_CONFIG in upcoming.mjs)
//   2. nanoka.cc static datamine JSON (gi, hsr, zzz, ww) -> status:'beta', src:'community'
//   3. Telegram public preview t.me/s/<channel> + batched Haiku extraction -> status:'leak', src:'community'
// Every request uses an honest project User-Agent, strict timeout, and isolated error handling.
import { http, htmlToText, isoVN } from '../lib/util.mjs';
import {
  RADAR_UA,
  isValidCharacterName,
  normUpcomingName,
  upcomingId
} from './upcoming.mjs';
import { extractTelegramLeaks } from '../ai/leaks.mjs';

export { RADAR_UA };

// Quick kill-switches for each source (all enabled by default).
// Set any flag to false to turn off a broken source immediately without changing crawler logic.
export const LEAK_SOURCES = {
  wiki: true,
  nanoka: true,
  telegram: true
};

export const NANOKA_BASE = 'https://static.nanoka.cc';
export const NANOKA_GAMES = ['gi', 'hsr', 'zzz', 'ww'];

// Configurable Telegram leak channels. Add entries for other games here once a reliable channel is verified.
export const TELEGRAM_CHANNELS = [
  {
    game: 'hsr',
    channel: 'StarRailLeaks',
    sourceName: 'StarRailLeaks (Telegram)',
    enabled: true
  }
];

export const HSR_PATHS = Object.freeze({
  Warrior: 'Destruction',
  Rogue: 'The Hunt',
  Mage: 'Erudition',
  Shaman: 'Harmony',
  Warlock: 'Nihility',
  Knight: 'Preservation',
  Priest: 'Abundance',
  Memory: 'Remembrance',
  Elation: 'Elation',
  Destruction: 'Destruction',
  Hunt: 'The Hunt',
  'The Hunt': 'The Hunt',
  Erudition: 'Erudition',
  Harmony: 'Harmony',
  Nihility: 'Nihility',
  Preservation: 'Preservation',
  Abundance: 'Abundance',
  Remembrance: 'Remembrance'
});

const HSR_ELEMENTS = Object.freeze({
  Physical: 'Physical',
  Fire: 'Fire',
  Ice: 'Ice',
  Lightning: 'Lightning',
  Thunder: 'Lightning',
  Wind: 'Wind',
  Quantum: 'Quantum',
  Imaginary: 'Imaginary'
});

export const GI_WEAPONS = Object.freeze({
  WEAPON_SWORD_ONE_HAND: 'Sword',
  WEAPON_CLAYMORE: 'Claymore',
  WEAPON_POLE: 'Polearm',
  WEAPON_BOW: 'Bow',
  WEAPON_CATALYST: 'Catalyst',
  Sword: 'Sword',
  Claymore: 'Claymore',
  Polearm: 'Polearm',
  Bow: 'Bow',
  Catalyst: 'Catalyst'
});

const GI_ELEMENTS = Object.freeze({
  Pyro: 'Pyro',
  Hydro: 'Hydro',
  Anemo: 'Anemo',
  Electro: 'Electro',
  Dendro: 'Dendro',
  Cryo: 'Cryo',
  Geo: 'Geo'
});

// Verified Kuro / Hakush.in WW enum IDs (cross-checked against Lucielle: element 5 = Spectro, weapon 3 = Pistols).
export const WW_ELEMENTS = Object.freeze({
  1: 'Glacio',
  2: 'Fusion',
  3: 'Electro',
  4: 'Aero',
  5: 'Spectro',
  6: 'Havoc',
  Glacio: 'Glacio',
  Fusion: 'Fusion',
  Electro: 'Electro',
  Aero: 'Aero',
  Spectro: 'Spectro',
  Havoc: 'Havoc'
});

export const WW_WEAPONS = Object.freeze({
  1: 'Broadblade',
  2: 'Sword',
  3: 'Pistols',
  4: 'Gauntlets',
  5: 'Rectifier',
  Broadblade: 'Broadblade',
  Sword: 'Sword',
  Pistols: 'Pistols',
  Gauntlets: 'Gauntlets',
  Rectifier: 'Rectifier'
});

const ZZZ_ELEMENTS = Object.freeze({
  Physical: 'Physical',
  Fire: 'Fire',
  Ice: 'Ice',
  Electric: 'Electric',
  Ether: 'Ether',
  Frost: 'Frost',
  'Auric Ink': 'Auric Ink'
});

const MIN_REAL_RELEASE_MS = Date.UTC(2000, 0, 1);

// Parses nanoka release timestamps (epoch seconds, epoch ms, or "YYYY-MM-DD HH:MM:SS").
// Returns null for missing values, 0, or placeholder epoch dates like "1970-01-01 00:00:00".
export function parseNanokaReleaseMs(val) {
  if (val == null || val === '' || val === 0 || val === '0') return null;
  if (typeof val === 'number' || (typeof val === 'string' && /^\d+$/.test(val.trim()))) {
    const n = Number(val);
    if (!Number.isFinite(n) || n <= 86400 * 365) return null;
    const ms = n < 1e12 ? n * 1000 : n;
    return ms >= MIN_REAL_RELEASE_MS ? ms : null;
  }
  if (typeof val === 'string') {
    const s = val.trim();
    const isoLike = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(s) && !/[zZ]|[+-]\d{2}:?\d{2}$/.test(s)
      ? `${s.replace(' ', 'T')}Z`
      : s;
    const ms = Date.parse(isoLike);
    return Number.isFinite(ms) && ms >= MIN_REAL_RELEASE_MS ? ms : null;
  }
  return null;
}

const CODENAME_RE = /^(?:Avatar|Agent|Npc|Char)[_-]|(?:^|_)Size\d+_|_(?:Female|Male)_/i;

// Extracts the trailing name token from internal ZZZ codenames like "Avatar_Female_Size03_Secilia" -> "Secilia".
// Returns null if the string is not an internal codename.
export function extractCodenameToken(raw) {
  const s = String(raw || '').trim();
  if (!s || !CODENAME_RE.test(s)) return null;
  const parts = s.split(/[_-]+/).filter(Boolean);
  while (parts.length > 1 && /^(?:\d+|v\d+|sp\d*|alt\d*)$/i.test(parts[parts.length - 1])) {
    parts.pop();
  }
  const last = parts[parts.length - 1] || '';
  return /^[A-Za-z][A-Za-z0-9]{2,}$/.test(last) ? last : null;
}

function levenshtein(a, b) {
  const m = a.length, n = b.length;
  if (a === b) return 0;
  if (!m) return n;
  if (!n) return m;
  let prev = Array.from({ length: n + 1 }, (_, j) => j);
  for (let i = 1; i <= m; i++) {
    const cur = [i];
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + cost);
    }
    prev = cur;
  }
  return prev[n];
}

// Fuzzy-matches a temporary codename token (e.g. "Secilia", "Hugie") against wiki names for the same game
// (e.g. ["Cecilia Lorei", "Hugie Hermond"]). Returns the matching wiki name, or null if no confident match.
export function fuzzyMatchWikiName(token, wikiNames) {
  const normTok = normUpcomingName(token);
  if (normTok.length < 3) return null;
  const names = Array.isArray(wikiNames) ? wikiNames : [...(wikiNames || [])];
  if (!names.length) return null;

  let bestName = null;
  let bestDist = Infinity;
  let bestRatio = Infinity;
  let tied = false;

  for (const rawWiki of names) {
    const wikiName = String(rawWiki || '').trim();
    if (!wikiName) continue;
    const full = normUpcomingName(wikiName);
    const words = wikiName.split(/[\s•·:–—-]+/).map(normUpcomingName).filter(w => w.length >= 3);
    const candidates = full.length >= 3 ? [full, ...words] : words;

    let minD = Infinity;
    let minR = Infinity;
    for (const c of candidates) {
      if (c === normTok) { minD = 0; minR = 0; break; }
      const minLen = Math.min(normTok.length, c.length);
      const maxLen = Math.max(normTok.length, c.length);
      if (minLen < 4) continue;
      const maxDist = Math.min(2, Math.floor(maxLen * 0.34));
      if (maxLen - minLen > maxDist) continue;
      const d = levenshtein(normTok, c);
      if (d <= maxDist) {
        const r = d / maxLen;
        if (d < minD || (d === minD && r < minR)) { minD = d; minR = r; }
      }
    }

    if (minD === Infinity) continue;
    if (minD < bestDist || (minD === bestDist && minR < bestRatio - 1e-9)) {
      bestDist = minD;
      bestRatio = minR;
      bestName = wikiName;
      tied = false;
    } else if (minD === bestDist && Math.abs(minR - bestRatio) <= 1e-9 && bestName !== wikiName) {
      tied = true;
    }
  }

  if (!bestName || (tied && bestDist > 0)) return null;
  return bestName;
}

export function readManifestGame(manifest, game) {
  const node = manifest?.[game] || manifest?.games?.[game] || manifest?.data?.[game];
  if (!node || typeof node !== 'object' || Array.isArray(node)) return null;
  const rawLatest = node.latest || node.version || node.beta || (Array.isArray(node.available) ? node.available[node.available.length - 1] : null);
  const latest = rawLatest != null ? String(rawLatest).trim() : '';
  if (!latest || !/^[A-Za-z0-9._+-]+$/.test(latest) || latest.includes('..')) return null;
  const live = node.live != null ? String(node.live).trim() : null;
  const rawNew = node.new?.character ?? node.new?.characters ?? node.new?.avatar ?? node.new?.avatars ?? node.newCharacters ?? [];
  const newIds = Array.isArray(rawNew) ? rawNew.map(x => String(x).trim()).filter(Boolean) : [];
  return { latest, live, newIds };
}

function majMin(ver) {
  const m = String(ver || '').match(/^(\d+\.\d+)/);
  return m ? m[1] : null;
}

function adaptHsr(id, entry) {
  const rawName = String(entry?.en || entry?.name || '').trim();
  const isProtag = /^\{?nickname\}?$/i.test(rawName) || /^player(?:boy|girl)/i.test(String(entry?.icon || ''));
  if (isProtag) return { name: null, releasedName: 'Trailblazer' };

  const rankStr = String(entry?.rank ?? '');
  let rarity;
  if (/5$|Type5/i.test(rankStr)) rarity = '5★';
  else if (/4$|Type4/i.test(rankStr)) rarity = '4★';

  const element = HSR_ELEMENTS[entry?.damageType] || HSR_ELEMENTS[entry?.element];
  const path = HSR_PATHS[entry?.baseType] || HSR_PATHS[entry?.path];
  const imgSrc = /^\d+$/.test(id) ? `${NANOKA_BASE}/assets/hsr/avatarshopicon/${id}.webp` : undefined;

  return {
    name: isValidCharacterName(rawName) ? rawName : null,
    releasedName: rawName || null,
    rarity,
    element,
    path,
    imgSrc,
    imgFile: imgSrc ? `nanoka-hsr-${id}.webp` : undefined
  };
}

function adaptGi(id, entry) {
  const rawName = String(entry?.en || entry?.name || '').trim();
  if (/^player(?:boy|girl)/i.test(String(entry?.icon || ''))) {
    return { name: null, releasedName: 'Traveler' };
  }

  const rankStr = String(entry?.rank ?? '');
  let rarity;
  if (/QUALITY_ORANGE|^5$/i.test(rankStr)) rarity = '5★';
  else if (/QUALITY_PURPLE|^4$/i.test(rankStr)) rarity = '4★';

  const element = GI_ELEMENTS[entry?.element];
  const weapon = GI_WEAPONS[entry?.weapon];

  return {
    name: isValidCharacterName(rawName) ? rawName : null,
    releasedName: rawName || null,
    rarity,
    element,
    weapon
  };
}

function adaptZzz(id, entry, wikiNames) {
  const rawName = String(entry?.en || entry?.EN || entry?.name || entry?.code || '').trim();
  let name = null;
  let releasedName = null;

  const codenameTok = extractCodenameToken(rawName);
  if (codenameTok || CODENAME_RE.test(rawName)) {
    const matched = codenameTok ? fuzzyMatchWikiName(codenameTok, wikiNames) : null;
    if (matched && isValidCharacterName(matched)) {
      name = matched;
      releasedName = matched;
    }
  } else {
    releasedName = rawName || null;
    if (isValidCharacterName(rawName)) {
      name = rawName;
    }
  }

  const rankStr = String(entry?.rank ?? '').trim().toUpperCase();
  let rarity;
  if (rankStr === '4' || rankStr === 'S' || rankStr === 'S-RANK') rarity = 'S-Rank';
  else if (rankStr === '3' || rankStr === 'A' || rankStr === 'A-RANK') rarity = 'A-Rank';

  const element = typeof entry?.element === 'string' ? ZZZ_ELEMENTS[entry.element.trim()] : undefined;

  return { name, releasedName, rarity, element };
}

function adaptWw(id, entry) {
  const rawName = String(entry?.en || entry?.name || '').trim();
  if (/^rover\b/i.test(rawName)) return { name: null, releasedName: 'Rover' };

  const rankStr = String(entry?.rank ?? '').trim();
  let rarity;
  if (rankStr === '5') rarity = '5★';
  else if (rankStr === '4') rarity = '4★';

  const element = WW_ELEMENTS[entry?.element];
  const weapon = WW_WEAPONS[entry?.weapon];

  return {
    name: isValidCharacterName(rawName) ? rawName : null,
    releasedName: rawName || null,
    rarity,
    element,
    weapon
  };
}

function toEntries(charData) {
  if (Array.isArray(charData)) {
    return charData
      .filter(x => x && typeof x === 'object')
      .map(x => [String(x.id ?? x.Id ?? '').trim(), x])
      .filter(([id]) => !!id);
  }
  if (charData && typeof charData === 'object') {
    return Object.entries(charData).filter(([, v]) => v && typeof v === 'object');
  }
  return [];
}

// Adapts a single game's nanoka character.json payload into upcoming beta entries and a list of
// already-released character names (entries with a real release date < now).
export function adaptNanokaGame(game, charData, newIds = [], {
  now = new Date(),
  live = null,
  latest = null,
  wikiNames = []
} = {}) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = +nowDate;
  const nowIso = isoVN(nowDate);
  const newSet = new Set((Array.isArray(newIds) ? newIds : []).map(x => String(x).trim()));

  const latestMM = majMin(latest);
  const liveMM = majMin(live);
  // Only report `version` when the beta build major.minor differs from live (e.g. ww 4.0 vs 3.8, zzz 3.5 vs 3.4).
  const version = latestMM && liveMM && latestMM !== liveMM ? latestMM : undefined;

  const entries = toEntries(charData);
  const hasReleaseDates = entries.some(([, entry]) => parseNanokaReleaseMs(entry.release ?? entry.releaseDate ?? entry.release_time) != null);
  const wikiNameSet = new Set(
    (Array.isArray(wikiNames) ? wikiNames : [...(wikiNames || [])])
      .map(normUpcomingName)
      .filter(Boolean)
  );

  const released = [];
  const releasedSeen = new Set();
  const upcoming = [];
  const upcomingSeen = new Set();

  for (const [id, entry] of entries) {
    let parsed;
    if (game === 'hsr') parsed = adaptHsr(id, entry);
    else if (game === 'gi') parsed = adaptGi(id, entry);
    else if (game === 'zzz') parsed = adaptZzz(id, entry, wikiNames);
    else if (game === 'ww') parsed = adaptWw(id, entry);
    else continue;

    const releaseMs = parseNanokaReleaseMs(entry.release ?? entry.releaseDate ?? entry.release_time);
    const isPastRelease = releaseMs != null && releaseMs < nowMs;
    // For games whose nanoka character.json has no release dates (e.g. ZZZ, WW),
    // treat every entry outside new.character as already released, except names in Wiki Upcoming.
    const isInferredReleased = !hasReleaseDates && !newSet.has(id);

    if (isPastRelease || isInferredReleased) {
      if (parsed.releasedName) {
        const rk = normUpcomingName(parsed.releasedName);
        const keepViaWikiUpcoming = isInferredReleased && rk && wikiNameSet.has(rk);
        if (rk && !keepViaWikiUpcoming && !releasedSeen.has(rk)) {
          releasedSeen.add(rk);
          released.push(parsed.releasedName);
        }
      }
      continue; // Already released (even if modified in beta new.character diff)
    }

    if (!newSet.has(id)) continue;
    if (!parsed.name) continue;

    const uk = normUpcomingName(parsed.name);
    if (!uk || upcomingSeen.has(uk)) continue;
    upcomingSeen.add(uk);

    const rec = {
      id: upcomingId(game, parsed.name),
      game,
      name: parsed.name,
      status: 'beta',
      src: 'community',
      sourceName: 'nanoka',
      sources: ['nanoka'],
      url: 'https://nanoka.cc/',
      when: version ? `Beta phiên bản ${version}` : 'Beta (datamine)',
      note: 'Theo dữ liệu beta (datamine nanoka.cc), chưa công bố chính thức.',
      firstSeen: nowIso,
      updatedAt: nowIso
    };
    if (version) rec.version = version;
    if (parsed.rarity) rec.rarity = parsed.rarity;
    if (parsed.element) rec.element = parsed.element;
    if (parsed.path) rec.path = parsed.path;
    if (parsed.weapon) rec.weapon = parsed.weapon;
    if (parsed.imgSrc) {
      rec.imgSrc = parsed.imgSrc;
      rec.imgFile = parsed.imgFile;
    }
    upcoming.push(rec);
  }

  return { upcoming, released };
}

// Fetches nanoka.cc manifest + character.json for due games only. Never throws on network/schema error.
export async function crawlNanoka({
  due = null,
  now = new Date(),
  wikiNamesByGame = new Map(),
  enabled = LEAK_SOURCES.nanoka,
  fetchJson = (url, opts) => http(url, opts),
  timeout = 12000
} = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const targetGames = NANOKA_GAMES.filter(g => !dueSet || dueSet.has(g));
  const releasedByGame = new Map();

  if (!enabled) {
    return { upcoming: [], releasedByGame, errors: [], checked: [], status: 'off', note: 'đã tắt trong cấu hình' };
  }
  if (!targetGames.length) {
    return { upcoming: [], releasedByGame, errors: [], checked: [], status: 'skipped', note: 'không có game đến hạn' };
  }

  const reqOpts = { timeout, tries: 2, headers: { 'User-Agent': RADAR_UA } };
  let manifest;
  try {
    manifest = await fetchJson(`${NANOKA_BASE}/manifest.json`, reqOpts);
  } catch (e) {
    return {
      upcoming: [],
      releasedByGame,
      errors: [`nanoka manifest: ${e.message}`],
      checked: targetGames,
      status: 'error',
      note: `manifest lỗi: ${e.message}`
    };
  }

  const upcoming = [];
  const errors = [];
  const checked = [];
  let okCount = 0;

  const getWikiNames = g => {
    if (wikiNamesByGame instanceof Map) return wikiNamesByGame.get(g) || [];
    if (wikiNamesByGame && typeof wikiNamesByGame === 'object') return wikiNamesByGame[g] || [];
    return [];
  };

  for (const game of targetGames) {
    checked.push(game);
    const info = readManifestGame(manifest, game);
    if (!info) {
      errors.push(`nanoka ${game}: thiếu manifest`);
      continue;
    }
    try {
      const charData = await fetchJson(`${NANOKA_BASE}/${game}/${info.latest}/character.json`, reqOpts);
      const res = adaptNanokaGame(game, charData, info.newIds, {
        now,
        live: info.live,
        latest: info.latest,
        wikiNames: getWikiNames(game)
      });
      upcoming.push(...res.upcoming);
      if (res.released.length) releasedByGame.set(game, res.released);
      okCount++;
    } catch (e) {
      errors.push(`nanoka ${game}: ${e.message}`);
    }
  }

  const status = !okCount && errors.length ? 'error' : errors.length ? 'warn' : 'ok';
  const note = `${upcoming.length} beta (${okCount}/${targetGames.length} game)${errors.length ? `, ${errors.length} lỗi` : ''}`;
  return { upcoming, releasedByGame, errors, checked, status, note };
}

// Balanced <div>...</div> inner HTML extractor so nested divs inside a Telegram message never truncate text.
function extractDivInner(html, openTagRe) {
  const m = openTagRe.exec(html);
  if (!m) return '';
  const start = m.index + m[0].length;
  const tagRe = /<(\/?)div\b[^>]*>/gi;
  tagRe.lastIndex = start;
  let depth = 1;
  let tm;
  while ((tm = tagRe.exec(html))) {
    if (tm[1] === '/') {
      depth--;
      if (depth === 0) return html.slice(start, tm.index);
    } else {
      depth++;
    }
  }
  return html.slice(start);
}

// Parses public Telegram preview HTML (https://t.me/s/<channel>) into ~15 most recent posts: [{ id, date, text, url }].
export function parseTelegramHtml(html, channel, { limit = 15 } = {}) {
  const raw = String(html || '');
  if (!raw) return [];

  // Split into individual message blocks on tgme_widget_message_wrap or data-post boundaries.
  let blocks = raw.split(/(?=<div\b[^>]*class="[^"]*\btgme_widget_message_wrap\b)/i);
  if (blocks.length <= 1) {
    blocks = raw.split(/(?=<div\b[^>]*data-post=)/i);
  }

  const byId = new Map();
  const chanEsc = String(channel || '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const postRe = chanEsc
    ? new RegExp(`data-post=["']${chanEsc}\\/(\\d+)["']`, 'i')
    : /data-post=["'][^/"']+\/(\d+)["']/i;
  const dateHrefRe = /class="[^"]*\btgme_widget_message_date\b[^"]*"[^>]*href="https?:\/\/t\.me\/[^/"']+\/(\d+)"/i;

  for (const block of blocks) {
    const pm = block.match(postRe) || block.match(dateHrefRe);
    if (!pm) continue;
    const id = pm[1];
    if (!id) continue;

    const dm = block.match(/<time\b[^>]*datetime=["']([^"']+)["']/i);
    const date = dm ? dm[1].trim() : '';

    // Prefer the main js-message_text div (ignores quoted tgme_widget_message_reply preview).
    let inner = extractDivInner(
      block,
      /<div\b[^>]*class=["'][^"']*(?:\btgme_widget_message_text\b[^"']*\bjs-message_text\b|\bjs-message_text\b[^"']*\btgme_widget_message_text\b)[^"']*["'][^>]*>/i
    );
    if (!inner) {
      const noReply = block.replace(/<a\b[^>]*class=["'][^"']*\btgme_widget_message_reply\b[^"']*["'][^>]*>[\s\S]*?<\/a>/gi, '');
      inner = extractDivInner(
        noReply,
        /<div\b[^>]*class=["'][^"']*\btgme_widget_message_text\b[^"']*["'][^>]*>/i
      );
    }
    const text = htmlToText(inner);
    if (!text) continue;

    byId.set(id, {
      id,
      date,
      text,
      url: `https://t.me/${channel}/${id}`
    });
  }

  const sorted = [...byId.values()].sort((a, b) => Number(a.id) - Number(b.id));
  return limit > 0 ? sorted.slice(-limit) : sorted;
}

// Aggregates validated AI leak mentions for one Telegram channel and applies visibility filtering:
// keep only characters with confidence:'high' OR mentioned across >= 2 distinct posts OR corroborated by another source.
export function aggregateTelegramMentions(mentions, postsById, {
  game,
  channel,
  sourceName = `${channel} (Telegram)`,
  corroboratedNames = new Set(),
  now = new Date()
} = {}) {
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowIso = isoVN(nowDate);
  const corrobSet = corroboratedNames instanceof Set
    ? corroboratedNames
    : new Set([...(corroboratedNames || [])].map(normUpcomingName));

  const groups = new Map();
  for (const m of (Array.isArray(mentions) ? mentions : [])) {
    if (!m || !m.name || !m.postId) continue;
    const key = normUpcomingName(m.name);
    if (!key) continue;
    let arr = groups.get(key);
    if (!arr) { arr = []; groups.set(key, arr); }
    arr.push(m);
  }

  const out = [];
  for (const [key, list] of groups.entries()) {
    const distinctPosts = new Set(list.map(m => String(m.postId)));
    const hasHigh = list.some(m => m.confidence === 'high');
    const isCorroborated = corrobSet.has(key);

    if (!hasHigh && distinctPosts.size < 2 && !isCorroborated) continue;

    // Sort: high confidence first, then most recent postId first.
    const ranked = [...list].sort((a, b) =>
      (b.confidence === 'high' ? 1 : 0) - (a.confidence === 'high' ? 1 : 0)
      || (Number(b.postId) - Number(a.postId))
    );
    const primary = ranked[0];
    const pick = field => ranked.map(x => x[field]).find(v => v !== undefined && v !== null && v !== '');

    let firstSeen = nowIso;
    let earliestMs = Infinity;
    for (const pid of distinctPosts) {
      const post = postsById?.get ? postsById.get(pid) : postsById?.[pid];
      const ms = Date.parse(post?.date || '');
      if (Number.isFinite(ms) && ms < earliestMs) {
        earliestMs = ms;
        firstSeen = isoVN(new Date(ms));
      }
    }

    const version = pick('version');
    const element = pick('element');
    const path = pick('path');
    const rarity = pick('rarity');

    const rec = {
      id: upcomingId(game, primary.name),
      game,
      name: primary.name,
      status: 'leak',
      src: 'community',
      sourceName,
      sources: [sourceName],
      url: `https://t.me/${channel}/${primary.postId}`,
      when: version ? `Tin leak phiên bản ${version}` : 'Tin leak chưa xác nhận',
      note: distinctPosts.size >= 2
        ? `Nhắc tới trong ${distinctPosts.size} bài leak trên ${sourceName} (chưa xác nhận).`
        : `Theo bài leak trên ${sourceName} (chưa xác nhận).`,
      firstSeen,
      updatedAt: nowIso
    };
    if (version) rec.version = version;
    if (element) rec.element = element;
    if (path) rec.path = path;
    if (rarity) rec.rarity = rarity;
    out.push(rec);
  }

  return out;
}

// Fetches configured Telegram leak channels for due games, extracts only NEW posts in 1 Haiku call/channel,
// and applies the high-confidence / >=2 mentions/sources filter. Never throws on HTTP or AI failure.
export async function crawlTelegramLeaks({
  due = null,
  now = new Date(),
  channels = TELEGRAM_CHANNELS,
  enabled = LEAK_SOURCES.telegram,
  seenByChannel = {},
  aiCache = {},
  corroboratedNamesByGame = new Map(),
  fetchText = (url, opts) => http(url, { ...opts, as: 'text' }),
  ask,
  aiReady,
  timeout = 12000,
  limit = 15
} = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const active = (Array.isArray(channels) ? channels : []).filter(
    ch => ch && ch.enabled && ch.channel && ch.game && (!dueSet || dueSet.has(ch.game))
  );

  if (!enabled) {
    return { upcoming: [], processedByChannel: {}, aiCalls: 0, errors: [], checked: [], status: 'off', note: 'đã tắt trong cấu hình' };
  }
  if (!active.length) {
    return { upcoming: [], processedByChannel: {}, aiCalls: 0, errors: [], checked: [], status: 'skipped', note: 'không có kênh đến hạn' };
  }

  const upcoming = [];
  const processedByChannel = {};
  const errors = [];
  const checked = [];
  let aiCalls = 0;
  let okCount = 0;

  const getCorroborated = game => {
    const raw = corroboratedNamesByGame instanceof Map
      ? corroboratedNamesByGame.get(game)
      : corroboratedNamesByGame?.[game];
    return new Set([...(raw || [])].map(normUpcomingName).filter(Boolean));
  };

  for (const ch of active) {
    checked.push(`${ch.game}:${ch.channel}`);
    let html;
    try {
      html = await fetchText(`https://t.me/s/${encodeURIComponent(ch.channel)}`, {
        timeout,
        tries: 2,
        headers: { 'User-Agent': RADAR_UA }
      });
    } catch (e) {
      errors.push(`telegram ${ch.channel}: ${e.message}`);
      continue;
    }

    const posts = parseTelegramHtml(html, ch.channel, { limit });
    const postsById = new Map(posts.map(p => [p.id, p]));
    const prevSeen = new Set((seenByChannel?.[ch.channel] || []).map(String));

    const aiRes = await extractTelegramLeaks({
      game: ch.game,
      channel: ch.channel,
      posts,
      seenIds: prevSeen,
      cache: aiCache,
      now,
      ...(ask ? { ask } : {}),
      ...(aiReady ? { aiReady } : {})
    });
    aiCalls += aiRes.aiCalls || 0;

    if (!aiRes.ok) {
      errors.push(`telegram AI ${ch.channel}: ${aiRes.error || 'lỗi trích xuất'}`);
    } else {
      okCount++;
      if (aiRes.processedIds.length) {
        processedByChannel[ch.channel] = aiRes.processedIds;
      }
    }

    const recs = aggregateTelegramMentions(aiRes.entries, postsById, {
      game: ch.game,
      channel: ch.channel,
      sourceName: ch.sourceName || `${ch.channel} (Telegram)`,
      corroboratedNames: getCorroborated(ch.game),
      now
    });
    upcoming.push(...recs);
  }

  const status = !okCount && errors.length ? 'error' : errors.length ? 'warn' : 'ok';
  const note = `${upcoming.length} leak (${okCount}/${active.length} kênh, ${aiCalls} lượt AI)${errors.length ? `, ${errors.length} lỗi` : ''}`;
  return { upcoming, processedByChannel, aiCalls, errors, checked, status, note };
}
