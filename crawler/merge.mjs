import { isoVN } from './lib/util.mjs';
import { isValidCharacterName, isVariantName } from './sources/upcoming.mjs';

// Merge rules (plan §6):
// - a game whose sources failed keeps its previous data untouched;
// - crawler items replace the items they cover; reward and notes of the covered item carry over
//   when the crawler found none;
// - older items not covered stay (future announcements, predictions, endgame, livestream);
// - items that ended more than 2 days ago are dropped;
// - every game with a known version cycle always has its current and next version.

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
const ver = s => (String(s || '').match(/\b(\d+\.\d+)\b/) || [])[1];
const overlap = (a, b) => new Date(a.start) < new Date(b.end) && new Date(b.start) < new Date(a.end);
const CRAWLER_ID = /-(ann|post|v\d|wiki|s\d)/;

export function covers(n, o) {
  if (n.game !== o.game || n.kind !== o.kind) return false;
  if (n.kind === 'patch') { const vn = t => ver(t) || (String(t).match(/Mùa (\d+)/) || [])[1]; return !!vn(n.title) && vn(n.title) === vn(o.title); }
  if (!overlap(n, o)) return false;
  if (n.kind === 'banner') {
    const nf = (n.featured || []).map(norm), of = (o.featured || []).map(norm);
    if (nf.length && of.length) return of.some(x => nf.some(y => x && y && (x.includes(y) || y.includes(x))));
    return n.bannerType === o.bannerType && (n.bannerType === 'weapon' || n.bannerType === 'lightcone');
  }
  const same = (x, y) => { const a = norm(x), b = norm(String(y || '').replace(/\(.*?\)/g, '')); return !!a && !!b && b.length >= 6 && (a.includes(b.slice(0, 14)) || b.includes(a.slice(0, 14))); };
  // Vietnamese title or the English one (events read from a calendar picture only have English)
  return same(n.title, o.title) || same(n.titleEn, o.titleEn || o.title) || same(n.titleEn, o.title);
}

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
      if (o.kind === 'banner' && !CRAWLER_ID.test(o.id) && fresh.some(n => n.kind === 'banner' && n.bannerType === o.bannerType && Math.min(+new Date(n.end), +new Date(o.end)) - Math.max(+new Date(n.start), +new Date(o.start)) > 864e5)) continue;
      // a crawler item the source no longer returns was filtered or withdrawn: drop it
      if (CRAWLER_ID.test(o.id) && !o.predicted) continue;
      out.push(o); // not covered: future info, predictions, endgame, livestream
    }
    out.push(...fresh);
  }
  const cutoff = +now - 2 * 864e5;
  return out.filter(i => new Date(i.end) > cutoff);
}

export function carry(n, o) {
  if (!n.reward && o.reward) { n.reward = o.reward; n.free = o.free ?? true; }
  if (!n.note && o.note && !CRAWLER_ID.test(o.id)) n.note = o.note;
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

export function mergeCodes(oldCodes, results, now = new Date()) {
  const out = [];
  const games = new Set([...oldCodes.map(c => c.game), ...Object.keys(results)]);
  for (const game of games) {
    const res = results[game], old = oldCodes.filter(c => c.game === game);
    if (!res || !res.ok) { out.push(...old); continue; }
    for (const c of res.codes) {
      const prev = old.find(o => o.code === c.code);
      out.push({ ...c, addedAt: prev?.addedAt || now.toISOString() });
    }
  }
  return out.filter(c => !c.expires || new Date(c.expires) > now);
}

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

function stripUndef(obj) {
  const out = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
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

  const usePrevImg = !!prev.imgSrc;
  const merged = {
    ...prev,
    id: prev.id || inc.id,
    game: prev.game || inc.game,
    name: String(prev.name || '').trim() ? prev.name : inc.name,
    status,
    src,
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
    img: prev.img || inc.img,
    imgSrc: usePrevImg ? prev.imgSrc : inc.imgSrc,
    face: prev.face || inc.face,
    referer: usePrevImg ? prev.referer : inc.referer,
    wiki: prev.wiki || inc.wiki,
    portraitV: prev.portraitV ?? inc.portraitV,
    imgFile: usePrevImg ? prev.imgFile : inc.imgFile,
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
// - leaves non-due games untouched.
export function mergeUpcoming(oldUpcoming, incoming, { due = null, items = [], released = null, now = new Date(), staleDays = 120 } = {}) {
  const dueSet = due == null ? null : (due instanceof Set ? due : new Set(due));
  const isDue = g => !dueSet || dueSet.has(g);
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = +nowDate;
  const nowIso = isoVN(nowDate);

  const releasedByGame = new Map();
  const addReleased = (game, rawName) => {
    if (!game) return;
    const k = normChar(rawName);
    if (!k) return;
    let set = releasedByGame.get(game);
    if (!set) { set = new Set(); releasedByGame.set(game, set); }
    set.add(k);
  };
  for (const i of (Array.isArray(items) ? items : [])) {
    if (!i || i.kind !== 'banner' || i.src !== 'official' || i.predicted) continue;
    if (i.bannerType && i.bannerType !== 'character') continue;
    const st = Date.parse(i.start);
    if (!Number.isFinite(st) || st > nowMs) continue;
    for (const f of (i.featured || [])) addReleased(i.game, f);
    for (const f of (i.fourStar || [])) addReleased(i.game, f);
  }
  if (released instanceof Map) {
    for (const [g, names] of released.entries()) for (const n of (names || [])) addReleased(g, n);
  } else if (released && typeof released === 'object') {
    for (const [g, names] of Object.entries(released)) for (const n of (names || [])) addReleased(g, n);
  }

  const isReleased = u => {
    const set = releasedByGame.get(u.game);
    if (!set || !set.size) return false;
    const exact = normChar(u.name);
    if (exact && set.has(exact)) return true;
    if (!/[•·]|\b(?:sp|alter|variant)\b/i.test(String(u.name || ''))) {
      const base = normChar(String(u.name || '').replace(/\s*\([^)]*\)/g, ''));
      if (base && set.has(base)) return true;
    }
    return false;
  };

  const kept = [];
  const byKey = new Map();
  const keyOf = u => {
    const n = normChar(u.name);
    return n ? `${u.game}:${n}` : `${u.game}:id:${u.id}`;
  };

  for (const u of (Array.isArray(oldUpcoming) ? oldUpcoming : [])) {
    if (!u || !u.game || !u.name) continue;
    if (!isDue(u.game)) { kept.push(u); continue; }
    const item = { ...u };
    if (!item.firstSeen) item.firstSeen = nowIso;
    if (!item.updatedAt) item.updatedAt = nowIso;
    const srcs = mergeSources(item, null);
    if (srcs) item.sources = srcs;
    const k = keyOf(item);
    if (byKey.has(k)) byKey.set(k, combineUpcoming(byKey.get(k), item, nowIso));
    else byKey.set(k, item);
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
    const k = keyOf(inc);
    if (byKey.has(k)) byKey.set(k, combineUpcoming(byKey.get(k), inc, nowIso));
    else byKey.set(k, inc);
  }

  const dueOut = [];
  for (const u of byKey.values()) {
    if (isLegacyJunkUpcoming(u)) continue;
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

  const dateRank = u => {
    const t = Date.parse(u.date || '');
    return Number.isFinite(t) ? t : Infinity;
  };
  dueOut.sort((a, b) =>
    a.game.localeCompare(b.game)
    || (dateRank(a) - dateRank(b))
    || ((UPCOMING_STATUS_RANK[b.status] || 0) - (UPCOMING_STATUS_RANK[a.status] || 0))
    || a.name.localeCompare(b.name)
  );

  return [...kept, ...dueOut];
}
