// AI reading of a livestream summary ("Special Program | Intel Report", "Tổng Quan Tình Báo"): the only
// official place that gives every banner of a version, second half included, before its own notice.
// The Vietnamese pictures are read (names as shown in game); their dates are written day/month.
// Same error control as extract.mjs: two Haiku answers that pass validation and agree, else Sonnet.
import { rm } from 'node:fs/promises';
import { fromServer, isoVN, log } from '../lib/util.mjs';
import { askJson, HAIKU, SONNET } from './claude.mjs';
import { prepare } from './extract.mjs';

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '');

export const FAIL_RETRY_MS = 20 * 36e5;
export const FAIL_LONG_RETRY_MS = 7 * 864e5;
export const FAIL_LONG_AFTER = 4;

const PROMPT = (title, files) => `You read the official livestream summary pictures of a gacha game: "${title}".
Read every one of these files first: ${files.join(', ')}. They are consecutive slices of long pictures.

Find the limited banner sections (Signal Search / channels / wishes / Event Warp / Convene: "Kênh Hạn Giờ", "Kênh Trở Lại", "Cầu Nguyện", "Bước Nhảy Sự Kiện"...).
Each section prints a period and/or a phase label ("Kỳ 1", "Kỳ 2", "Phase I/1", "nửa đầu/nửa sau"), and one or more featured S-Rank / 5-star agents, characters or weapons (W-Engine / Light Cone / "Nón Ánh Sáng").
Return ONLY one JSON object, no prose:
{"banners":[{"featured":"","type":"character","phase":0,"start":{"after_update":false,"day":0,"month":0,"hour":0,"minute":0},"end":{"day":0,"month":0,"hour":0,"minute":0}}]}
Rules:
- One entry per featured S-Rank / 5-star (an agent/character and its W-Engine/Light Cone/weapon in the same section are two entries with the same dates or phase). Ignore 4-star rows.
- featured: the name exactly as printed. type: "character" for an agent/character, "weapon" for a W-Engine/Light Cone/weapon.
- phase: 1 or 2 when the section is labelled ("Kỳ 1", "Kỳ 2", "Phase I/1", "nửa đầu/nửa sau"); 3 when it says it runs for the whole version ("trong toàn bộ phiên bản"); else 0. Every entry of a section, weapons and Light Cones too, takes the phase of that section.
- Dates in these pictures are written day/month (Vietnamese), e.g. "12:00 01/01 - 14:59 21/01" is day 1 month 1 12:00 to day 21 month 1 14:59.
- When the period starts "after the version update" ("sau khi cập nhật"), set start.after_update true and leave the numbers 0.
- When no period is printed but the phase is 1, 2 or 3, return the entry with "start": null and "end": null (never zeros).
- Copy times exactly as printed (server time). Never invent a date: skip a section only when neither a period nor a phase label is printed.`;

function when(o, ctx, afterUpdate) {
  if (!o) return null;
  if (o.after_update) return afterUpdate || null;
  const [d, m, h, mi] = [o.day, o.month, o.hour, o.minute].map(Number);
  if (!(m >= 1 && m <= 12 && d >= 1 && d <= 31 && h >= 0 && h < 24 && mi >= 0 && mi < 60)) return null;
  const y = ctx.anchor.getUTCFullYear();
  return [y - 1, y, y + 1].map(Y => fromServer(Y, m, d, h, mi)).sort((a, b) => Math.abs(a - ctx.anchor) - Math.abs(b - ctx.anchor))[0];
}

function clean(data, ctx) {
  const problems = [], banners = [];
  if (!data || !Array.isArray(data.banners)) return { problems: ['không có danh sách banners'], banners };
  for (const b of data.banners) {
    const featured = String(b.featured || '').trim();
    if (!featured) { problems.push('banner không có tên'); continue; }
    const type = b.type === 'weapon' ? 'weapon' : 'character';
    const phase = [1, 2, 3].includes(Number(b.phase)) ? Number(b.phase) : 0;
    // Undated entry is valid only when both start and end are absent and a phase (1, 2, or 3 = whole version) is known.
    const blank = o => o == null || (!o.after_update && !Number(o.day) && !Number(o.month));
    if (blank(b.start) && blank(b.end)) {
      if (phase) {
        if (!banners.some(x => norm(x.featured) === norm(featured))) banners.push({ featured, type, phase, start: null, end: null });
        continue;
      }
      problems.push(`"${featured}": ngày không đọc được`);
      continue;
    }
    const s = when(b.start, ctx, ctx.afterUpdate), e = when(b.end, ctx);
    if (!s || !e) { problems.push(`"${featured}": ngày không đọc được`); continue; }
    if (!(s < e) || e - s > 60 * 864e5) { problems.push(`"${featured}": khoảng thời gian không hợp lệ`); continue; }
    if (s > ctx.window[1] || e < ctx.window[0]) { problems.push(`"${featured}": nằm ngoài phiên bản`); continue; }
    if (!banners.some(x => norm(x.featured) === norm(featured))) banners.push({ featured, type, phase, start: s, end: e });
  }
  if (!banners.length) problems.push('không đọc được banner nào');
  return { problems, banners };
}
const signature = bs => bs.map(b => [norm(b.featured), b.type, b.start ? 0 : b.phase || 0, b.start ? +b.start : '', b.end ? +b.end : ''].join('|')).sort().join('\n');

export async function extractBanners({ key, title, urls, ctx, sharp, cache, now = new Date(), ask = askJson, prepare: prepareFn = prepare }) {
  const nowMs = now instanceof Date ? +now : +new Date(now);
  const nowIso = new Date(nowMs).toISOString();
  const cached = cache[key];
  if (cached) {
    if (cached.ok !== false) return { ...cached, cached: true };
    const wait = (cached.fails || 0) >= FAIL_LONG_AFTER ? FAIL_LONG_RETRY_MS : FAIL_RETRY_MS;
    const at = Date.parse(cached.at);
    if (Number.isFinite(at) && nowMs - at < wait) return { ...cached, cached: true };
  }
  const { dir, files } = await prepareFn(urls, sharp, 36);
  const prompt = PROMPT(title, files), tries = [];
  try {
    const [a, b] = await Promise.allSettled([ask(HAIKU, prompt, dir, { turns: 50 }), ask(HAIKU, prompt, dir, { turns: 50 })]);
    const ca = a.status === 'fulfilled' ? clean(a.value.data, ctx) : { problems: [String(a.reason?.message || a.reason)], banners: [] };
    const cb = b.status === 'fulfilled' ? clean(b.value.data, ctx) : { problems: [String(b.reason?.message || b.reason)], banners: [] };
    tries.push({ model: 'haiku-1', problems: ca.problems }, { model: 'haiku-2', problems: cb.problems });
    let chosen = null, by = null, sonnetErr = false;
    if (!ca.problems.length && !cb.problems.length && signature(ca.banners) === signature(cb.banners)) { chosen = ca.banners; by = 'haiku'; }
    else {
      log(`AI: Haiku chưa chắc chắn cho "${title}" (${[...ca.problems, ...cb.problems].slice(0, 3).join('; ') || 'hai lần trả lời khác nhau'}), gọi Sonnet`);
      try {
        const s = await ask(SONNET, prompt, dir, { turns: 50 }), cs = clean(s.data, ctx);
        tries.push({ model: 'sonnet', problems: cs.problems });
        if (!cs.problems.length) { chosen = cs.banners; by = 'sonnet'; }
      } catch (e) { sonnetErr = true; tries.push({ model: 'sonnet', problems: [e.message] }); }
    }
    const out = { ok: !!chosen, by, title, at: nowIso, banners: (chosen || []).map(b => ({ ...b, start: b.start ? isoVN(b.start) : null, end: b.end ? isoVN(b.end) : null })), tries };
    if (out.ok) cache[key] = out;
    else if (a.status === 'fulfilled' && b.status === 'fulfilled' && !sonnetErr) {
      // Only cache real AI answers; network/limit/auth errors retry on the next run.
      const fails = (cached && cached.ok === false ? cached.fails || 0 : 0) + 1;
      cache[key] = { ok: false, at: nowIso, fails, tries };
      out.fails = fails;
    }
    return out;
  } finally { if (dir) await rm(dir, { recursive: true, force: true }); }
}

// Banners from the summary fill what the banner notices do not have yet (second half, reruns).
// A banner notice, when out, always wins: it has the exact Vietnamese channel name and picture.
// names printed in capitals ('THẬP PHƯƠNG RÈN TINH TÚ') are written as in game text
const nameCase = s => s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, c) => a + c.toUpperCase()) : s;
const UNDATED_NOTE = 'Tên theo bài tổng quan livestream chính thức; ngày là dự kiến theo nửa phiên bản, chờ thông báo trong game';

export function applySummaryBanners(items, { game, ver, banners: raw, url, patch, now = new Date() }) {
  const banners = raw.map(b => ({ ...b, featured: nameCase(b.featured) }));
  const ps = patch?.start ? new Date(patch.start) : null;
  const pe = patch?.end ? new Date(patch.end) : null;
  const hasPatch = !!(ps && pe && !isNaN(ps) && !isNaN(pe) && ps < pe);

  // Split boundary between phase 1 and phase 2 from running official notices (ignoring full-patch banners).
  let boundary = null;
  if (hasPatch) {
    const counts = new Map();
    for (const i of items) {
      if (i.game !== game || i.kind !== 'banner' || i.src !== 'official' || i.predicted || String(i.id).includes('-sum-')) continue;
      const s = new Date(i.start), e = new Date(i.end);
      if (Math.abs(s - ps) <= 3 * 864e5 && +e <= +pe - 5 * 864e5) {
        counts.set(+e, (counts.get(+e) || 0) + 1);
      }
    }
    // phase 1 notices are dropped soon after their end: keep the start estimated from them earlier
    const kept = items.find(i => i.game === game && i.kind === 'banner' && i.predicted && String(i.id).startsWith(`${game}-sum-${ver}-`) && new Date(i.start) - ps > 5 * 864e5);
    boundary = counts.size
      ? new Date([...counts.entries()].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0][0])
      : kept ? new Date(new Date(kept.start) - 60e3) : new Date((+ps + +pe) / 2);
  }

  let added = 0;
  const fresh = [], seen = new Set(), resolvedNames = new Set();
  // channel names known from the version notice (expected channels), by S-Rank name
  const channel = new Map(items.filter(i => i.game === game && i.kind === 'banner' && i.predicted && !String(i.id).includes('-sum-')).flatMap(i => [...(i.featured || []), i.weapon].filter(Boolean).map(n => [norm(n), i.title])));
  for (const b of banners) {
    const key = norm(b.featured);
    if (seen.has(key)) continue;
    const undated = !b.start && !b.end;
    let start = b.start, end = b.end;
    if (undated) {
      const phase = [1, 2, 3].includes(b.phase) ? b.phase : 0;
      if (!hasPatch || !phase) continue;
      start = phase === 2 ? isoVN(new Date(+boundary + 60e3)) : isoVN(ps);
      end = phase === 1 ? isoVN(boundary) : isoVN(pe);
      if (new Date(end) < now) continue; // that half is over
    }
    seen.add(key);
    resolvedNames.add(key);
    // Undated entries are skipped if an official notice matches anywhere in the same patch, or opens with the same half.
    const hitStart = undated ? ps : new Date(start);
    const hitEnd = undated ? pe : new Date(end);
    const hit = i => i.game === game && i.kind === 'banner' && !i.predicted && i.src === 'official' && !String(i.id).includes('-sum-') && new Date(i.start) < hitEnd && hitStart < new Date(i.end)
      && (b.type === 'character' ? (i.featured || []).some(f => norm(f) === key) : norm(i.weapon || '').includes(key) || norm(i.title).includes(key)
        || (undated && b.phase === 2 && i.bannerType === 'lightcone' && Math.abs(new Date(i.start) - new Date(start)) <= 2 * 864e5));
    if (items.some(hit)) continue;
    const id = `${game}-sum-${ver}-${key.slice(0, 30)}`;
    const bannerType = b.type === 'weapon' && game === 'hsr' ? 'lightcone' : b.type;
    const item = { id, game, kind: 'banner', bannerType, title: channel.get(key) || b.featured, featured: b.type === 'character' ? [b.featured] : [], weapon: b.type === 'weapon' ? b.featured : undefined, start, end, src: 'official', url, note: undated ? UNDATED_NOTE : 'Theo bài tổng quan livestream chính thức; giờ chính xác chờ thông báo banner trong game' };
    if (undated) item.predicted = true;
    fresh.push(item);
    added++;
  }
  // Replace previous summary items with the same id and expected channels for the same S-Rank.
  const freshIds = new Set(fresh.map(i => i.id));
  for (let k = items.length - 1; k >= 0; k--) {
    const i = items[k];
    if (i.game === game && i.kind === 'banner' && (freshIds.has(i.id) || ((i.predicted || i.src !== 'official') && [...(i.featured || []), i.weapon].some(n => n && resolvedNames.has(norm(n)))))) items.splice(k, 1);
  }
  items.push(...fresh);
  return { added };
}
