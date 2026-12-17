import { isoVN } from './lib/util.mjs';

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
