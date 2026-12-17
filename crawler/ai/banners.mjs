// AI reading of a livestream summary ("Special Program | Intel Report", "Tổng Quan Tình Báo"): the only
// official place that gives every banner of a version, second half included, before its own notice.
// The Vietnamese pictures are read (names as shown in game); their dates are written day/month.
// Same error control as extract.mjs: two Haiku answers that pass validation and agree, else Sonnet.
import { rm } from 'node:fs/promises';
import { fromServer, isoVN, log } from '../lib/util.mjs';
import { askJson, HAIKU, SONNET } from './claude.mjs';
import { prepare } from './extract.mjs';

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '');

const PROMPT = (title, files) => `You read the official livestream summary pictures of a gacha game: "${title}".
Read every one of these files first: ${files.join(', ')}. They are consecutive slices of long pictures.

Find the limited banner sections (Signal Search / channels / wishes / Event Warp / Convene: "Kênh Hạn Giờ", "Kênh Trở Lại", "Cầu Nguyện", "Bước Nhảy Sự Kiện"...).
Each section prints a period and one or more featured S-Rank / 5-star agents, characters or weapons (W-Engine / Light Cone / "Nón Ánh Sáng").
Return ONLY one JSON object, no prose:
{"banners":[{"featured":"","type":"character","start":{"after_update":false,"day":0,"month":0,"hour":0,"minute":0},"end":{"day":0,"month":0,"hour":0,"minute":0}}]}
Rules:
- One entry per featured S-Rank / 5-star (an agent/character and its W-Engine/Light Cone/weapon in the same section are two entries with the same dates).
- featured: the name exactly as printed. type: "character" for an agent/character, "weapon" for a W-Engine/Light Cone/weapon.
- Dates in these pictures are written day/month (Vietnamese), e.g. "12:00 01/01 - 14:59 21/01" is day 1 month 1 12:00 to day 21 month 1 14:59.
- When the period starts "after the version update" ("sau khi cập nhật"), set start.after_update true and leave the numbers 0.
- Copy times exactly as printed (server time). Never invent a date: skip a section whose period is not printed.`;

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
    const s = when(b.start, ctx, ctx.afterUpdate), e = when(b.end, ctx);
    if (!s || !e) { problems.push(`"${featured}": ngày không đọc được`); continue; }
    if (!(s < e) || e - s > 60 * 864e5) { problems.push(`"${featured}": khoảng thời gian không hợp lệ`); continue; }
    if (s > ctx.window[1] || e < ctx.window[0]) { problems.push(`"${featured}": nằm ngoài phiên bản`); continue; }
    if (!banners.some(x => norm(x.featured) === norm(featured))) banners.push({ featured, type, start: s, end: e });
  }
  if (!banners.length) problems.push('không đọc được banner nào');
  return { problems, banners };
}
const signature = bs => bs.map(b => [norm(b.featured), b.type, +b.start, +b.end].join('|')).sort().join('\n');

export async function extractBanners({ key, title, urls, ctx, sharp, cache }) {
  if (cache[key]) return { ...cache[key], cached: true };
  const { dir, files } = await prepare(urls, sharp, 36);
  const prompt = PROMPT(title, files), tries = [];
  try {
    const [a, b] = await Promise.allSettled([askJson(HAIKU, prompt, dir, { turns: 50 }), askJson(HAIKU, prompt, dir, { turns: 50 })]);
    const ca = a.status === 'fulfilled' ? clean(a.value.data, ctx) : { problems: [String(a.reason?.message || a.reason)], banners: [] };
    const cb = b.status === 'fulfilled' ? clean(b.value.data, ctx) : { problems: [String(b.reason?.message || b.reason)], banners: [] };
    tries.push({ model: 'haiku-1', problems: ca.problems }, { model: 'haiku-2', problems: cb.problems });
    let chosen = null, by = null;
    if (!ca.problems.length && !cb.problems.length && signature(ca.banners) === signature(cb.banners)) { chosen = ca.banners; by = 'haiku'; }
    else {
      log(`AI: Haiku chưa chắc chắn cho "${title}" (${[...ca.problems, ...cb.problems].slice(0, 3).join('; ') || 'hai lần trả lời khác nhau'}), gọi Sonnet`);
      try {
        const s = await askJson(SONNET, prompt, dir, { turns: 50 }), cs = clean(s.data, ctx);
        tries.push({ model: 'sonnet', problems: cs.problems });
        if (!cs.problems.length) { chosen = cs.banners; by = 'sonnet'; }
      } catch (e) { tries.push({ model: 'sonnet', problems: [e.message] }); }
    }
    const out = { ok: !!chosen, by, title, at: new Date().toISOString(), banners: (chosen || []).map(b => ({ ...b, start: isoVN(b.start), end: isoVN(b.end) })), tries };
    if (out.ok) cache[key] = out;
    return out;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

// Banners from the summary fill what the banner notices do not have yet (second half, reruns).
// A banner notice, when out, always wins: it has the exact Vietnamese channel name and picture.
// names printed in capitals ('THẬP PHƯƠNG RÈN TINH TÚ') are written as in game text
const nameCase = s => s === s.toUpperCase() ? s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, c) => a + c.toUpperCase()) : s;

export function applySummaryBanners(items, { game, ver, banners: raw, url }) {
  const banners = raw.map(b => ({ ...b, featured: nameCase(b.featured) }));
  let added = 0;
  const fresh = [];
  // channel names known from the version notice (expected channels), by S-Rank name
  const channel = new Map(items.filter(i => i.game === game && i.kind === 'banner' && i.predicted).flatMap(i => [...(i.featured || []), i.weapon].filter(Boolean).map(n => [norm(n), i.title])));
  for (const b of banners) {
    const hit = i => i.game === game && i.kind === 'banner' && !i.predicted && i.src === 'official' && !String(i.id).includes('-sum-') && new Date(i.start) < new Date(b.end) && new Date(b.start) < new Date(i.end)
      && (b.type === 'character' ? (i.featured || []).some(f => norm(f) === norm(b.featured)) : norm(i.weapon || '').includes(norm(b.featured)) || norm(i.title).includes(norm(b.featured)));
    if (items.some(hit)) continue;
    const id = `${game}-sum-${ver}-${norm(b.featured).slice(0, 30)}`;
    const bannerType = b.type === 'weapon' && game === 'hsr' ? 'lightcone' : b.type;
    fresh.push({ id, game, kind: 'banner', bannerType, title: channel.get(norm(b.featured)) || b.featured, featured: b.type === 'character' ? [b.featured] : [], weapon: b.type === 'weapon' ? b.featured : undefined, start: b.start, end: b.end, src: 'official', url, note: 'Theo bài tổng quan livestream chính thức; giờ chính xác chờ thông báo banner trong game' });
    added++;
  }
  // a channel expected from the version notice is replaced by the same S-Rank read from the summary
  const names = new Set(banners.map(b => norm(b.featured)));
  for (let k = items.length - 1; k >= 0; k--) { const i = items[k]; if (i.game === game && i.kind === 'banner' && (i.predicted || i.src !== 'official') && [...(i.featured || []), i.weapon].some(n => n && names.has(norm(n)))) items.splice(k, 1); }
  items.push(...fresh);
  return { added };
}
