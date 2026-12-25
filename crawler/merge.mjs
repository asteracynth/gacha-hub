import { isoVN } from './lib/util.mjs';
import { betterImage, imageRank, RANK } from './lib/img-rank.mjs';
import { isValidCharacterName, isVariantName, buildReleasedMap, isReleasedCharacter } from './sources/upcoming.mjs';
import { PULL_CURRENCIES } from './lib/currencies.mjs';

// Merge rules (plan §6):
// - a game whose sources failed keeps its previous data untouched;
// - crawler items replace the items they cover; reward and notes of the covered item carry over
//   when the crawler found none;
// - older items not covered stay (future announcements, predictions, endgame, livestream);
// - items that ended more than 2 days ago are dropped;
// - a running or future crawler item missing from the answer stays until ITEM_MISS_LIMIT successful
//   crawls in a row did not have it (lists are often partial); one that was replaced, or whose own
//   notice was read again without it, leaves at once; a source that warned (partial) does not count;
// - every game with a known version cycle always has its current and next version.

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
const ver = s => (String(s || '').match(/\b(\d+\.\d+)\b/) || [])[1];
const overlap = (a, b) => new Date(a.start) < new Date(b.end) && new Date(b.start) < new Date(a.end);
const CRAWLER_ID = /-(ann|post|v\d|wiki|off|s\d)/;

// banner of a livestream summary printed without dates: its names are official, its period is an estimate
const estimated = i => i.kind === 'banner' && i.predicted && /-sum-/.test(i.id);

export function covers(n, o) {
  // a calendar event may have been turned into an endgame mode by an earlier run, while its notice comes in as an event
  const lateNotice = /-ann-/.test(n.id) && /-cal-/.test(o.id) && [n.kind, o.kind].every(k => k === 'event' || k === 'endgame');
  if (n.game !== o.game || (n.kind !== o.kind && !lateNotice)) return false;
  if (n.kind === 'patch') { const vn = t => ver(t) || (String(t).match(/Mùa (\d+)/) || [])[1]; return !!vn(n.title) && vn(n.title) === vn(o.title); }
  if (!overlap(n, o)) return false;
  if (n.kind === 'banner') {
    // only the notice of the same half replaces it, not one that runs for the whole version
    if (estimated(o)) {
      const names = i => [...(i.featured || []), i.weapon, i.title].map(norm).filter(Boolean), key = norm(o.featured?.[0] || o.weapon);
      return names(n).some(x => x.includes(key)) || (n.bannerType === o.bannerType && Math.abs(new Date(n.start) - new Date(o.start)) <= 2 * 864e5);
    }
    const nf = (n.featured || []).map(norm), of = (o.featured || []).map(norm);
    if (nf.length && of.length) return of.some(x => nf.some(y => x && y && (x.includes(y) || y.includes(x))));
    return n.bannerType === o.bannerType && (n.bannerType === 'weapon' || n.bannerType === 'lightcone');
  }
  const same = (x, y) => { const a = norm(x), b = norm(String(y || '').replace(/\(.*?\)/g, '')); return !!a && !!b && b.length >= 6 && (a.includes(b.slice(0, 14)) || b.includes(a.slice(0, 14))); };
  // Vietnamese title or the English one (events read from a calendar picture only have English)
  return same(n.title, o.title) || same(n.titleEn, o.titleEn || o.title) || same(n.titleEn, o.title) || same(n.title, o.titleEn);
}

// counted on the item itself (`missed`): it disappears with the item and resets when the item returns
export const ITEM_MISS_LIMIT = 3;
const PARENT_ID = /^[a-z]+-(?:ann|post)-\d+/;

export function mergeItems(oldItems, results, now = new Date()) {
  const out = [];
  for (const game of new Set([...oldItems.map(i => i.game), ...Object.keys(results)])) {
    const res = results[game], old = oldItems.filter(i => i.game === game);
    if (!res || !res.ok) { out.push(...old); continue; }
    const fresh = res.items.map(i => ({ ...i }));
    const ids = new Set(fresh.map(i => i.id));
    for (const o of old) {
      if (o.src === 'rule') continue; // predictions are recomputed every run
      if (ids.has(o.id)) { const n = fresh.find(i => i.id === o.id); carry(n, o); continue; }
      const n = fresh.find(i => covers(i, o));
      if (n) { carry(n, o); continue; }
      // the official banner list is complete for its period: older banners overlapping it are wrong
      if (o.kind === 'banner' && !estimated(o) && !CRAWLER_ID.test(o.id) && fresh.some(n => n.kind === 'banner' && n.bannerType === o.bannerType && Math.min(+new Date(n.end), +new Date(o.end)) - Math.max(+new Date(n.start), +new Date(o.start)) > 864e5)) continue;
      // a crawler item the source no longer returns was filtered or withdrawn, or the answer was partial
      if (CRAWLER_ID.test(o.id) && !o.predicted) {
        const missed = (o.missed || 0) + (res.partial ? 0 : 1);
        if (!(new Date(o.end) > now) || res.read?.has((o.id.match(PARENT_ID) || [])[0]) || missed >= ITEM_MISS_LIMIT) continue;
        out.push(missed ? { ...o, missed } : o);
        continue;
      }
      out.push(o); // not covered: future info, predictions, endgame, livestream
    }
    out.push(...fresh);
  }
  const cutoff = +now - 2 * 864e5;
  return out.filter(i => new Date(i.end) > cutoff);
}

const PAID_CURRENCY_RE = new RegExp(Object.values(PULL_CURRENCIES).flatMap(g => [g.paidCurrency, g.paidCurrencyVi]).filter(Boolean).join('|'), 'i');

export function carry(n, o) {
  // a stored reward with amounts says more than item names alone; never onto a paid event, never paid currency
  if (o.reward && !n.paid && !PAID_CURRENCY_RE.test(o.reward) && (!n.reward || (/×\s*\d/.test(o.reward) && !/×\s*\d/.test(n.reward)))) { n.reward = o.reward; n.free = o.free ?? true; }
  // a hand-made or predicted banner note ("Giờ ước tính") must not describe the official banner that replaces it
  const replaced = o.kind === 'banner' && (o.src === 'community' || o.predicted) && n.src === 'official';
  if (!n.note && o.note && !CRAWLER_ID.test(o.id) && !replaced) n.note = o.note;
  if (!n.featured?.length && o.featured?.length) n.featured = o.featured;
  if (!n.img && o.img) { n.img = o.img; if (o.imgSrc) n.imgSrc = o.imgSrc; }
  if (!n.summary && o.summary) n.summary = o.summary;
}

// Next version, predicted from the cycle when no announcement exists yet.
export function predictVersions(items, cycles, now = new Date()) {
  for (const [game, days] of Object.entries(cycles)) {
    const patches = items.filter(i => i.game === game && i.kind === 'patch').sort((a, b) => new Date(a.start) - new Date(b.start));
    const cur = patches.find(p => new Date(p.start) <= now && new Date(p.end) > now);
    if (!cur) continue;
    const hasNext = patches.some(p => Math.abs(new Date(p.start) - new Date(cur.end)) < 864e5);
    if (hasNext) continue;
    const v = ver(cur.title), [maj, min] = v ? v.split('.').map(Number) : [];
    const start = new Date(cur.end), end = new Date(+start + days * 864e5);
    items.push({ id: `${game}-v${v ? `${maj}.${min + 1}` : 'next'}-predicted`, game, kind: 'patch', title: v ? `Phiên bản ${maj}.${min + 1}` : 'Phiên bản tiếp theo', start: isoVN(start), end: isoVN(end), predicted: true, src: 'rule', note: `Dự đoán theo chu kỳ ${days} ngày` });
  }
  return items;
}

// Codes of one game from several sources; `from` remembers who lists each code.
// runs: [{ source, healthy, codes }]; healthy is false when the source threw or warned.
export function gatherCodes(runs) {
  const map = new Map();
  for (const { source, codes } of runs) {
    for (const c of codes || []) {
      const key = String(c.code || '').trim().toUpperCase();
      if (!key) continue;
      const prev = map.get(key);
      if (!prev) map.set(key, { ...c, code: key, from: [source] });
      else {
        if (!prev.reward && c.reward) prev.reward = c.reward;
        if (!prev.from.includes(source)) prev.from.push(source);
      }
    }
  }
  return { codes: [...map.values()], failed: runs.filter(r => !r.healthy).map(r => r.source) };
}

// codes stored before `from` existed: the wiki ones are src 'wiki', the rest come from hoyo-codes
const codeSources = c => c.from || [c.src === 'wiki' ? 'wiki' : 'hoyo-codes'];
const CODE_KEEP_DAYS = 30;

export function mergeCodes(oldCodes, results, now = new Date()) {
  const out = [];
  const games = new Set([...oldCodes.map(c => c.game), ...Object.keys(results)]);
  for (const game of games) {
    const res = results[game], old = oldCodes.filter(c => c.game === game);
    if (!res || !res.ok) { out.push(...old); continue; }
    const failed = res.failed || [];
    for (const c of res.codes) {
      const prev = old.find(o => o.code === c.code);
      out.push({ ...c, addedAt: prev?.addedAt || now.toISOString() });
    }
    // kept only when every source that listed it failed this time (a healthy one that dropped it is right)
    for (const o of old) {
      const from = codeSources(o);
      if (!failed.length || res.codes.some(c => c.code === o.code) || !from.every(s => failed.includes(s))) continue;
      const missingSince = o.missingSince || now.toISOString();
      if (now - new Date(missingSince) <= CODE_KEEP_DAYS * 864e5) out.push({ ...o, from, missingSince });
    }
  }
  return out.filter(c => !c.expires || new Date(c.expires) > now);
}

// Petit Planet has no "version update" notice: a season runs at least as long as the official events
// and calls that carry its name.
export function extendSeasonPatch(items) {
  for (const p of items.filter(i => i.game === 'pp' && i.kind === 'patch')) {
    const key = norm((p.title.match(/Season of [A-Z][a-z]+/) || [])[0]);
    if (!key) continue;
    const last = items.filter(i => i.game === 'pp' && i.src === 'official' && (i.kind === 'event' || i.kind === 'banner') && norm(`${i.title} ${i.titleEn || ''}`).includes(key))
      .map(i => i.end).sort((a, b) => new Date(a) - new Date(b)).pop();
    if (last && new Date(last) > new Date(p.end)) Object.assign(p, { end: last, approxEnd: true, note: 'Ngày kết thúc mùa ước tính theo các sự kiện chính thức của mùa' });
  }
  return items;
}

// Characters without a release date get the start of their version, marked dateApprox. Recomputed
// every run from the patch items; a real date (no dateApprox) is never touched.
const VAGUE_WHEN_RE = /\d\.x\b|các bản/i;
const DRIP_GAMES = new Set(['gi', 'zzz', 'hsr']);

// When the post a stored entry links to was published. Run before mergeUpcoming, which may move
// the link away from the post; the date is kept from then on.
export function stampAnnounced(upcoming, articles) {
  const posted = new Map(articles.filter(a => a.url && Date.parse(a.date)).map(a => [a.url, isoVN(new Date(a.date))]));
  return upcoming.map(u => !u.announcedAt && posted.has(u.url) ? { ...u, announcedAt: posted.get(u.url) } : u);
}

export function estimateUpcomingDates(upcoming, items, now = new Date()) {
  const out = upcoming.map(u => {
    if (!u.dateApprox) return u;
    const { date, dateApprox, ...rest } = u;
    return rest;
  });
  for (let k = 0; k < out.length; k++) {
    const u = out[k];
    if (u.date || VAGUE_WHEN_RE.test(u.when || '')) continue;
    const patches = items.filter(i => i.game === u.game && i.kind === 'patch' && ver(i.title))
      .map(p => ({ start: +new Date(p.start), end: +new Date(p.end), v: ver(p.title).split('.').map(Number) }))
      .sort((a, b) => a.start - b.start);
    const last = patches[patches.length - 1];
    if (!last) continue;
    const version = u.version || (String(u.when || '').match(/(?:bản|version)\s*(\d+\.\d+)/i) || [])[1];
    let start;
    if (version) {
      const [, major, minor] = (String(version).match(/^(\d+)\.(\d+)$/) || []).map(Number);
      const hit = patches.find(p => p.v[0] === major && p.v[1] === minor);
      if (hit) start = hit.start;
      else {
        // a new major number follows x.8 or x.9 only, and only when the target says so
        const steps = major === last.v[0] ? minor - last.v[1] : major === last.v[0] + 1 && minor === 0 && last.v[1] >= 8 ? 1 : 0;
        if (steps > 0 && steps <= 6) start = last.end + (steps - 1) * (last.end - last.start);
      }
    } else if (u.status === 'official' && u.announcedAt && DRIP_GAMES.has(u.game)) {
      // announced without a version: HoYoverse presents the characters of the next one
      const t = +new Date(u.announcedAt);
      start = patches.find(p => p.start <= t && t < p.end)?.end;
    }
    if (start > +now) out[k] = { ...u, date: isoVN(new Date(start)), dateApprox: true };
  }
  return out.sort(byUpcomingOrder);
}

const byUpcomingOrder = (a, b) => {
  const rank = u => { const t = Date.parse(u.date || ''); return Number.isFinite(t) ? t : Infinity; };
  return a.game.localeCompare(b.game)
    || (rank(a) - rank(b))
    || ((UPCOMING_STATUS_RANK[b.status] || 0) - (UPCOMING_STATUS_RANK[a.status] || 0))
    || a.name.localeCompare(b.name);
};

export const normChar = s => String(s || '')
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/đ/g, 'd')
  .replace(/[^a-z0-9]+/g, '');

const UPCOMING_STATUS_RANK = { leak: 1, beta: 2, official: 3 };
const UPCOMING_SRC_RANK = { community: 1, wiki: 2, official: 3 };

function sanitizeUpcomingSrc(status, src) {
  if (status !== 'official' && src === 'official') return 'community';
  return UPCOMING_SRC_RANK[src] ? src : (status === 'official' ? 'official' : 'community');
}

function mergeSources(prev, inc) {
  const seen = new Set();
  const out = [];
  const add = val => {
    const s = String(val || '').trim();
    if (!s) return;
    const k = s.toLowerCase();
    if (seen.has(k)) return;
    seen.add(k);
    out.push(s);
  };
  for (const s of (Array.isArray(prev?.sources) ? prev.sources : [])) add(s);
  add(prev?.sourceName);
  for (const s of (Array.isArray(inc?.sources) ? inc.sources : [])) add(s);
  add(inc?.sourceName);
  return out.length ? out : undefined;
}

function earliestIso(a, b, fallback) {
  const ta = Date.parse(a || ''), tb = Date.parse(b || '');
  if (Number.isFinite(ta) && Number.isFinite(tb)) return ta <= tb ? a : b;
  if (Number.isFinite(ta)) return a;
  if (Number.isFinite(tb)) return b;
  return fallback;
}

function latestIso(a, b, fallback) {
  const ta = Date.parse(a || ''), tb = Date.parse(b || '');
  if (Number.isFinite(ta) && Number.isFinite(tb)) return ta >= tb ? a : b;
  if (Number.isFinite(ta)) return a;
  if (Number.isFinite(tb)) return b;
  return fallback;
}

function normCharWords(s) {
  return String(s || '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
}

function isPrefixMergeExcluded(name) {
  const s = String(name || '');
  return isVariantName(s) || /[()（）]/.test(s);
}

function isStrictWordPrefix(shortWords, longWords) {
  if (!shortWords.length || shortWords.length >= longWords.length) return false;
  for (let i = 0; i < shortWords.length; i++) {
    if (shortWords[i] !== longWords[i]) return false;
  }
  return true;
}

function collapsePrefixDuplicates(entries, nowIso) {
  const byGame = new Map();
  for (const item of entries) {
    let arr = byGame.get(item.game);
    if (!arr) { arr = []; byGame.set(item.game, arr); }
    arr.push(item);
  }

  const out = [];
  for (const list of byGame.values()) {
    const meta = list.map((item, idx) => ({
      idx,
      item,
      excluded: isPrefixMergeExcluded(item.name),
      words: normCharWords(item.name)
    }));

    const mergeInto = new Map();
    for (const a of meta) {
      if (a.excluded || !a.words.length) continue;
      let matchIdx = -1;
      let matchCount = 0;
      for (const b of meta) {
        if (b.idx === a.idx || b.excluded) continue;
        if (isStrictWordPrefix(a.words, b.words)) {
          matchIdx = b.idx;
          matchCount++;
          if (matchCount > 1) break;
        }
      }
      if (matchCount === 1) {
        mergeInto.set(a.idx, matchIdx);
      }
    }

    const mergedByRoot = new Map();
    for (const m of meta) {
      if (!mergeInto.has(m.idx)) {
        mergedByRoot.set(m.idx, m.item);
      }
    }

    for (const [shortIdx, targetIdx] of mergeInto.entries()) {
      let rootIdx = targetIdx;
      const visited = new Set([shortIdx]);
      while (mergeInto.has(rootIdx) && !visited.has(rootIdx)) {
        visited.add(rootIdx);
        rootIdx = mergeInto.get(rootIdx);
      }
      const longItem = mergedByRoot.get(rootIdx);
      const shortItem = meta[shortIdx].item;
      if (longItem) {
        const combined = combineUpcoming(longItem, shortItem, nowIso);
        combined.name = longItem.name; // full name wins over a truncated one; the short form is not an alias
        const al = mergeAliases(longItem.name, longItem.aliases, shortItem.aliases);
        if (al) combined.aliases = al; else delete combined.aliases;
        combined.updatedAt = latestIso(longItem.updatedAt, shortItem.updatedAt, nowIso);
        mergedByRoot.set(rootIdx, combined);
      }
    }

    out.push(...mergedByRoot.values());
  }

  return out;
}

function stripUndef(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

const OFFICIAL_ARTICLE_URL_RE = /^https?:\/\/(?:www\.)?(?:hoyolab\.com\/article\/\d+|(?:[a-z0-9-]+\.)?kurogame\.com\/[^?#]*\/news\/detail\/\d+)/i;

function normalizeArticleUrl(url) {
  const s = String(url || '').trim();
  if (!s) return '';
  return s.replace(/[?#].*$/, '').replace(/\/+$/, '').toLowerCase();
}

function isOfficialArticleUrl(url) {
  return OFFICIAL_ARTICLE_URL_RE.test(normalizeArticleUrl(url));
}

function isArticleSourceName(name, url) {
  const s = String(name || '').trim().toLowerCase();
  if (!s) return false;
  if (s === 'thông báo chính thức') return true;
  if (/hoyolab\.com\/article\/\d+/i.test(url)) return s === 'hoyolab';
  if (/kurogame\.com\/[^?#]*\/news\/detail\/\d+/i.test(url)) return s === 'kuro games' || s === 'kuro';
  return false;
}

const FULL_CRAWLED_INFO = { title: true, text: true, ai: true, full: true, resolvedByTitle: true };

function normalizeCrawledInfo(raw) {
  if (!raw || typeof raw !== 'object') return FULL_CRAWLED_INFO;
  const title = raw.title !== undefined ? Boolean(raw.title) : true;
  const text = Boolean(raw.text);
  const ai = Boolean(raw.ai);
  const needsAi = Boolean(raw.needsAi);
  const full = raw.full !== undefined ? Boolean(raw.full) : (text && (!needsAi || ai));
  const resolvedByTitle = Boolean(raw.resolvedByTitle);
  return { title, text, ai, full, resolvedByTitle };
}

function mergeCrawledInfo(prev, next) {
  if (!prev) return next;
  return {
    title: Boolean(prev.title || next.title),
    text: Boolean(prev.text || next.text),
    ai: Boolean(prev.ai || next.ai),
    full: Boolean(prev.full || next.full),
    resolvedByTitle: Boolean(prev.resolvedByTitle || next.resolvedByTitle)
  };
}

function canPruneArticleEntry(item, info) {
  if (!info) return false;
  if (item.via === 'title') return Boolean(info.title);
  if (item.via === 'text') return Boolean(info.full);
  if (item.via === 'ai') return Boolean(info.full && info.ai);
  return Boolean(info.full || info.resolvedByTitle);
}

function buildCrawledArticleMap(crawledArticles) {
  const byGame = new Map();
  if (!crawledArticles) return byGame;
  const add = (game, url, info = FULL_CRAWLED_INFO) => {
    if (!game) return;
    const normUrl = normalizeArticleUrl(url);
    if (!normUrl || !isOfficialArticleUrl(normUrl)) return;
    let map = byGame.get(game);
    if (!map) { map = new Map(); byGame.set(game, map); }
    map.set(normUrl, mergeCrawledInfo(map.get(normUrl), info));
  };
  const addGameEntries = (game, entries) => {
    if (!entries) return;
    if (entries instanceof Map) {
      for (const [u, info] of entries.entries()) add(game, u, normalizeCrawledInfo(info));
    } else if (entries instanceof Set || Array.isArray(entries)) {
      for (const u of entries) {
        if (typeof u === 'string') add(game, u, FULL_CRAWLED_INFO);
        else if (u && typeof u === 'object') add(game, u.url, normalizeCrawledInfo(u));
      }
    } else if (typeof entries === 'object') {
      for (const [u, info] of Object.entries(entries)) add(game, u, normalizeCrawledInfo(info));
    }
  };
  if (Array.isArray(crawledArticles)) {
    for (const a of crawledArticles) {
      if (a && typeof a === 'object') add(a.game, a.url, normalizeCrawledInfo(a));
    }
  } else if (crawledArticles instanceof Map) {
    for (const [game, entries] of crawledArticles.entries()) addGameEntries(game, entries);
  } else if (typeof crawledArticles === 'object') {
    for (const [game, entries] of Object.entries(crawledArticles)) addGameEntries(game, entries);
  }
  return byGame;
}

function isProducedByArticle(u, normUrl, incomingByArticle) {
  const list = incomingByArticle.get(`${u.game}:${normUrl}`);
  if (!list || !list.length) return false;
  const uNorm = normChar(u.name);
  const uWords = normCharWords(u.name);
  const uExcluded = isPrefixMergeExcluded(u.name);
  for (const inc of list) {
    if (uNorm && inc.norm === uNorm) return true;
    if (!uExcluded && !inc.excluded && uWords.length && inc.words.length) {
      if (isStrictWordPrefix(inc.words, uWords) || isStrictWordPrefix(uWords, inc.words)) return true;
    }
  }
  return false;
}

function isLegacyJunkUpcoming(u) {
  const hasUrl = typeof u.url === 'string' && u.url.trim().length > 0;
  const hasSourceName = typeof u.sourceName === 'string' && u.sourceName.trim().length > 0;
  const hasSources = Array.isArray(u.sources) && u.sources.some(s => typeof s === 'string' && s.trim().length > 0);
  if (hasUrl || hasSourceName || hasSources) return false;
  const hasValidName = isValidCharacterName(u.name)
    || (isVariantName(u.name) && isValidCharacterName(String(u.name || '').replace(/\s*\([^)]*\)/g, '').trim()));
  return !hasValidName;
}

// Union of every known name for one character except the display name itself (compared by normChar).
function mergeAliases(displayName, ...lists) {
  const seen = new Set([normChar(displayName)]);
  const out = [];
  for (const l of lists) {
    for (const a of (Array.isArray(l) ? l : [l])) {
      const t = String(a || '').trim();
      const k = normChar(t);
      if (!t || k.length < 3 || seen.has(k)) continue;
      seen.add(k);
      out.push(t);
    }
  }
  return out.length ? out : undefined;
}

// "Firefly SP", "Firefly (SP)", "Nicole (bản SP)", "SP Firefly", "X Alter" -> base character "Firefly".
export function parseLeakVariantBase(name) {
  const s = String(name || '').trim();
  // the marker must be a separate word or sit in a matching bracket (never glued: Walter, Wisp, Gasp are not variants)
  const m = s.match(/^(.+?)\s+(?:bản\s+|ban\s+)?(?:SP|Alter)$/i)
    || s.match(/^(.+?)\s*[(（]\s*(?:bản\s+|ban\s+)?(?:SP|Alter)\s*[)）]$/i)
    || s.match(/^(?:SP|Alter)\s+(.+)$/i);
  if (!m) return null;
  const base = m[1].trim();
  return base && !/[•·]/.test(base) ? base : null;
}

// Leaks call a variant "X SP"; official sources call it "X • <title>". Same game, same base character and
// exactly ONE unreleased "X • …" variant -> same character: keep the official name, collect the leak name as alias.
function collapseLeakVariants(entries, nowIso, isReleased) {
  const byGame = new Map();
  for (const item of entries) {
    if (!byGame.has(item.game)) byGame.set(item.game, []);
    byGame.get(item.game).push(item);
  }
  const out = [];
  for (const list of byGame.values()) {
    const dropped = new Set();
    const replace = new Map();
    for (const s of list) {
      const base = parseLeakVariantBase(s.name);
      const baseKey = base ? normChar(base) : '';
      if (!baseKey) continue;
      const cands = list.filter(c => c !== s && !dropped.has(c) && /[•·]/.test(c.name)
        && !parseLeakVariantBase(c.name)
        && normChar(String(c.name).split(/[•·]/)[0]) === baseKey
        && !isReleased(c));
      if (cands.length !== 1) continue;
      const target = replace.get(cands[0]) || cands[0];
      const combined = combineUpcoming(target, s, nowIso);
      combined.name = target.name;
      combined.aliases = mergeAliases(target.name, target.aliases, s.aliases, s.name);
      if (combined.aliases === undefined) delete combined.aliases;
      combined.updatedAt = latestIso(target.updatedAt, s.updatedAt, nowIso);
      replace.set(cands[0], combined);
      dropped.add(s);
    }
    for (const item of list) {
      if (dropped.has(item)) continue;
      out.push(replace.get(item) || item);
    }
  }
  return out;
}

function combineUpcoming(prev, inc, nowIso) {
  const prevSt = UPCOMING_STATUS_RANK[prev.status] || 0;
  const incSt = UPCOMING_STATUS_RANK[inc.status] || 0;
  const prevSrc = UPCOMING_SRC_RANK[prev.src] || 0;
  const incSrc = UPCOMING_SRC_RANK[inc.src] || 0;
  const statusUp = incSt > prevSt;
  const srcUp = incSt === prevSt && incSrc > prevSrc;
  const sameTier = incSt === prevSt && incSrc === prevSrc;
  const stronger = statusUp || srcUp;
  const preferInc = stronger || sameTier;

  const status = statusUp ? inc.status : (UPCOMING_STATUS_RANK[prev.status] ? prev.status : (inc.status || 'leak'));
  const src = sanitizeUpcomingSrc(status, stronger ? inc.src : (prev.src || inc.src));

  const pick = key => {
    const first = preferInc ? inc[key] : prev[key];
    const second = preferInc ? prev[key] : inc[key];
    if (first !== undefined && first !== null && first !== '') return first;
    if (second !== undefined && second !== null && second !== '') return second;
    return undefined;
  };

  const date = pick('date');
  let when;
  if (inc.date && !prev.date && inc.when) when = inc.when;
  else if (prev.date && !inc.date && !stronger && prev.when) when = prev.when;
  else when = pick('when');

  const confirmedPlayable = (prev.confirmedPlayable === true || inc.confirmedPlayable === true)
    ? true
    : (prev.confirmedPlayable === false || inc.confirmedPlayable === false ? false : undefined);

  // the picture travels with its referer, file, wiki page, local copy and face crop: never a mix of two
  const imgFrom = betterImage(prev, inc) === 'inc' ? inc : prev;
  // Display name: the most official source wins when the names differ (e.g. datamine codename -> official name);
  // every other name the character is known by goes to `aliases`.
  let name = String(prev.name || '').trim() ? prev.name : inc.name;
  if (stronger && String(inc.name || '').trim() && normChar(inc.name) !== normChar(prev.name)) name = inc.name;
  const aliases = mergeAliases(name, prev.aliases, inc.aliases, prev.name, inc.name);
  // the entry seen first keeps its id (stars/pull counts are keyed by it); the other id stays in `ids`
  const incOlder = Date.parse(inc.firstSeen || '') < Date.parse(prev.firstSeen || '');
  const id = (incOlder ? (inc.id || prev.id) : (prev.id || inc.id));
  const ids = [...new Set([prev.id, inc.id, ...(prev.ids || []), ...(inc.ids || [])].filter(x => x && x !== id))];
  const npcBefore = (prev.npcBefore === true || inc.npcBefore === true) ? true : undefined;
  const merged = {
    ...prev,
    id,
    ids: ids.length ? ids : undefined,
    game: prev.game || inc.game,
    name,
    aliases,
    npcBefore,
    status,
    src,
    via: pick('via'),
    sourceName: pick('sourceName'),
    sources: mergeSources(prev, inc),
    url: pick('url'),
    element: pick('element'),
    path: pick('path'),
    weapon: pick('weapon'),
    rarity: pick('rarity'),
    version: pick('version'),
    date,
    when,
    note: pick('note'),
    confirmedPlayable,
    img: imgFrom.imgSrc ? imgFrom.img : (prev.img || inc.img),
    imgSrc: imgFrom.imgSrc,
    face: imgFrom.imgSrc ? imgFrom.face : (prev.face || inc.face),
    referer: imgFrom.referer,
    wiki: imgFrom === inc ? inc.wiki : (prev.wiki || (inc.imgSrc && imageRank(inc) === RANK.NONE ? undefined : inc.wiki)),
    portraitV: prev.portraitV ?? inc.portraitV,
    imgFile: imgFrom.imgFile,
    announcedAt: earliestIso(prev.announcedAt, inc.announcedAt),
    firstSeen: earliestIso(prev.firstSeen, inc.firstSeen, nowIso),
    updatedAt: inc.updatedAt || nowIso
  };
  return stripUndef(merged);
}

// Pure merge for feed.upcoming[]:
// - groups by (game, normalized name) ignoring accents, case, whitespace and dashes/punctuation;
// - promotes leak -> beta -> official (and community -> wiki -> official) when a stronger source
//   confirms the same character, preserving firstSeen and id; never downgrades;
// - collects deduplicated `sources: [sourceName...]` across merged sources;
// - drops characters that already have a running/past official character banner or appear in
//   `released` (e.g. nanoka character.json past releases), keeping variants ("X • Y", SP/Alter);
// - drops entries (including official article posts without a future banner date) not seen again
//   for > staleDays (default 120);
// - backfills missing firstSeen/updatedAt to now on first merge so they start counting rather than expiring immediately;
// - drops entries whose sole source is an official article (HoYoLAB/Kuro) that was re-crawled
//   in this run (`crawledArticles`) but no longer yields that character; multi-source entries
//   only lose the article source;
// - leaves non-due games untouched.
export function mergeUpcoming(oldUpcoming, incoming, { due = null, items = [], released = null, crawledArticles = null, now = new Date(), staleDays = 120 } = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const isDue = g => !dueSet || dueSet.has(g);
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = +nowDate;
  const nowIso = isoVN(nowDate);

  const releasedByGame = buildReleasedMap({ items, released, now: nowDate });
  const isReleased = u => isReleasedCharacter(u.game, u.name, releasedByGame);

  const crawledByGame = buildCrawledArticleMap(crawledArticles);
  const incomingByArticle = new Map();
  if (crawledByGame.size) {
    for (const raw of (Array.isArray(incoming) ? incoming : [])) {
      if (!raw || !raw.game || !raw.name || !isDue(raw.game)) continue;
      const normUrl = normalizeArticleUrl(raw.url);
      if (!normUrl || !isOfficialArticleUrl(normUrl)) continue;
      const rawSources = mergeSources(raw, null) || [];
      if (rawSources.length && !rawSources.some(s => isArticleSourceName(s, normUrl))) continue;
      const key = `${raw.game}:${normUrl}`;
      let arr = incomingByArticle.get(key);
      if (!arr) { arr = []; incomingByArticle.set(key, arr); }
      arr.push({
        norm: normChar(raw.name),
        words: normCharWords(raw.name),
        excluded: isPrefixMergeExcluded(raw.name)
      });
    }
  }

  const kept = [];
  const byKey = new Map();
  const keyOf = u => {
    const n = normChar(u.name);
    return n ? `${u.game}:${n}` : `${u.game}:id:${u.id}`;
  };
  // Every name/alias of a stored character points to its key, so a character known by several names is one entry.
  const nameIdx = new Map();
  const namesOf = u => [u.name, ...(Array.isArray(u.aliases) ? u.aliases : [])]
    .map(n => normChar(n)).filter(n => n.length >= 3).map(n => `${u.game}:${n}`);
  const upsert = u => {
    let k = keyOf(u);
    if (!byKey.has(k)) {
      for (const nk of namesOf(u)) {
        const hit = nameIdx.get(nk);
        if (!hit || !byKey.has(hit)) continue;
        const t = byKey.get(hit);
        // two official entries with different dates are different banners, never merge them on a name alias
        if (t.status === 'official' && u.status === 'official' && t.date && u.date && t.date !== u.date) continue;
        k = hit; break;
      }
    }
    const merged = byKey.has(k) ? combineUpcoming(byKey.get(k), u, nowIso) : u;
    byKey.set(k, merged);
    nameIdx.set(keyOf(merged), k);
    const own = new Set([`${merged.game}:${normChar(merged.name)}`, `${u.game}:${normChar(u.name)}`]);
    for (const nk of [...namesOf(merged), ...namesOf(u)]) {
      // an alias never takes over a name that is another entry's own name
      const prevK = nameIdx.get(nk);
      if (!own.has(nk) && prevK && prevK !== k && byKey.has(prevK) && `${byKey.get(prevK).game}:${normChar(byKey.get(prevK).name)}` === nk) continue;
      nameIdx.set(nk, k);
    }
  };

  for (const u of (Array.isArray(oldUpcoming) ? oldUpcoming : [])) {
    if (!u || !u.game || !u.name) continue;
    if (!isDue(u.game)) { kept.push(u); continue; }
    const item = { ...u };
    // an estimate never takes part in merging or expiry: it is computed again afterwards
    if (item.dateApprox) { delete item.date; delete item.dateApprox; }
    if (!item.firstSeen) item.firstSeen = nowIso;
    if (!item.updatedAt) item.updatedAt = nowIso;
    const srcs = mergeSources(item, null);
    if (srcs) item.sources = srcs;

    const crawledMap = crawledByGame.get(item.game);
    const normUrl = normalizeArticleUrl(item.url);
    const articleInfo = crawledMap && normUrl && isOfficialArticleUrl(normUrl) ? crawledMap.get(normUrl) : null;
    if (articleInfo && canPruneArticleEntry(item, articleInfo)) {
      const itemSources = Array.isArray(item.sources) ? item.sources : [];
      const hasArticleSrc = !itemSources.length || itemSources.some(s => isArticleSourceName(s, normUrl));
      if (hasArticleSrc && !isProducedByArticle(item, normUrl, incomingByArticle)) {
        const otherSources = itemSources.filter(s => !isArticleSourceName(s, normUrl));
        if (!otherSources.length) continue;
        item.sources = otherSources;
        if (isArticleSourceName(item.sourceName, normUrl)) {
          item.sourceName = otherSources[0];
        }
        if (item.wiki) item.url = item.wiki;
        else delete item.url;
        delete item.via;
      }
    }

    upsert(item);
  }

  for (const raw of (Array.isArray(incoming) ? incoming : [])) {
    if (!raw || !raw.game || !raw.name) continue;
    if (!isDue(raw.game)) continue;
    const status = UPCOMING_STATUS_RANK[raw.status] ? raw.status : 'leak';
    const src = sanitizeUpcomingSrc(status, raw.src);
    const inc = stripUndef({
      ...raw,
      status,
      src,
      sources: mergeSources(raw, null),
      firstSeen: raw.firstSeen || nowIso,
      updatedAt: raw.updatedAt || nowIso
    });
    upsert(inc);
  }

  const nonJunk = [];
  for (const u of byKey.values()) {
    if (isLegacyJunkUpcoming(u)) continue;
    nonJunk.push(u);
  }

  const collapsed = collapseLeakVariants(collapsePrefixDuplicates(nonJunk, nowIso), nowIso, isReleased);
  const dueOut = [];
  for (const u of collapsed) {
    if (isReleased(u)) continue;
    if (staleDays > 0) {
      const dateMs = Date.parse(u.date || '');
      const isFutureBanner = u.status === 'official' && u.src === 'official' && Number.isFinite(dateMs) && dateMs > nowMs;
      if (!isFutureBanner) {
        const lastSeenMs = Date.parse(u.updatedAt || u.firstSeen || '');
        if (Number.isFinite(lastSeenMs) && nowMs - lastSeenMs > staleDays * 864e5) continue;
      }
    }
    dueOut.push(u);
  }

  dueOut.sort(byUpcomingOrder);

  return [...kept, ...dueOut];
}
