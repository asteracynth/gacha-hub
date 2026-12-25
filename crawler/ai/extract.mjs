// AI extraction of schedule pictures (version event calendars, WuWa event pages).
// Error control, in order:
//   1. a strict prompt: copy names and dates exactly as printed, never guess;
//   2. Haiku runs twice independently; both answers must pass validation AND agree on every
//      title, date and currency amount;
//   3. otherwise Sonnet answers, and its answer must pass validation too;
//   4. if Sonnet fails as well the picture is skipped and reported.
// Dates and years are resolved by code (fromServer), never by the model.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { http, fromServer, isoVN, log } from '../lib/util.mjs';
import { CURRENCY_NAMES, PULL_CURRENCY_EXACT_RE } from '../lib/currencies.mjs';
import { askJson, HAIKU, SONNET } from './claude.mjs';

export const FAIL_RETRY_DAYS = 7;
const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');

const PROMPT = (title, files) => `You read the official picture(s) of a gacha game announcement: "${title}".
Read every one of these files first: ${files.join(', ')}.
They are consecutive slices of one long picture when there are several.

Return ONLY one JSON object, no prose:
{"events":[{"title":"","start":"","end":"","rewards":[{"name":"","qty":null}],"summary":""}]}
Rules:
- One entry per event shown. Do not list wishes / banners / Convene / Signal Search as events. Skip permanent modes with no dates.
- title: copy the event name exactly as printed (the big name, not a subtitle or the event type).
- start, end: copy exactly as printed ("12/16", "01/08", "2026-12-03 10:00"). If only one date is printed, put it in start and leave end "". Never invent a year or time.
- summary: 2 short sentences in Vietnamese, neutral tone, saying what the event is and how to take part, only from what the picture shows (empty if the picture has no description).
- rewards: each reward shown for that event with the number printed on or next to its icon; qty null when no number is printed. Use the printed English name, or the plain item name (${CURRENCY_NAMES.join(', ')}, Mora...).`;

// ---- pictures: download, cut very tall ones into readable slices ----
export async function prepare(urls, sharp, cap = 24) {
  const dir = join(tmpdir(), 'gr-ai-' + createHash('sha1').update(urls.join('|')).digest('hex').slice(0, 10));
  await mkdir(dir, { recursive: true });
  const files = [];
  let n = 0;
  for (const u of urls) {
    const { buf } = await http(u, { as: 'buf', timeout: 60000 });
    const meta = await sharp(buf).metadata();
    const W = Math.min(meta.width, 1600), scale = W / meta.width, H = Math.round(meta.height * scale);
    const img = await sharp(buf).resize({ width: W }).jpeg({ quality: 85 }).toBuffer();
    const step = 1700;
    for (let top = 0; top < H && files.length < cap; top += step - 120) {
      const h = Math.min(step, H - top);
      if (h < 150) break;
      const f = `p${++n}.jpg`;
      await writeFile(join(dir, f), await sharp(img).extract({ left: 0, top, width: W, height: h }).toBuffer());
      files.push(f);
      if (files.length >= cap) break;
    }
  }
  return { dir, files };
}

// ---- dates: "12/16" (year from the version window) or "2026-12-03 10:00" (server time) ----
function resolve(str, ctx, isEnd) {
  const s = String(str || '').trim();
  if (!s) return null;
  const full = s.match(/(\d{4})[\/-](\d{1,2})[\/-](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (full) return { d: fromServer(full[1], full[2], full[3], full[4] ?? (isEnd ? 3 : 10), full[5] ?? (isEnd ? 59 : 0)), timed: !!full[4] };
  const md = s.match(/(\d{1,2})[\/-](\d{1,2})(?:\s+(\d{1,2}):(\d{2}))?/);
  if (!md) return null;
  const mo = +md[1], da = +md[2];
  if (mo < 1 || mo > 12 || da < 1 || da > 31) return null;
  // the year that puts the date closest to the version window
  const anchor = ctx.anchor || new Date();
  const cands = [anchor.getUTCFullYear() - 1, anchor.getUTCFullYear(), anchor.getUTCFullYear() + 1].map(y => fromServer(y, mo, da, md[3] ?? (isEnd ? 3 : 10), md[4] ?? (isEnd ? 59 : 0)));
  const d = cands.sort((a, b) => Math.abs(a - anchor) - Math.abs(b - anchor))[0];
  return { d, timed: !!md[3] };
}

export function clean(data, ctx) {
  const problems = [], events = [];
  if (!data || !Array.isArray(data.events)) return { problems: ['không có danh sách events'], events };
  for (const e of data.events) {
    const title = String(e.title || '').trim();
    if (!title) { problems.push('event không có tên'); continue; }
    if (/event wish|convene|signal search|banner/i.test(title)) continue; // banners are not events
    const s = resolve(e.start, ctx, false), en = resolve(e.end, ctx, true);
    if (!s) { problems.push(`"${title}": ngày bắt đầu không đọc được (${e.start})`); continue; }
    if (en && !(s.d < en.d)) problems.push(`"${title}": bắt đầu không trước kết thúc`);
    // an event only has to overlap the version (long events start in the previous one); one that does not is dropped, not fatal
    if (ctx.window && (s.d > ctx.window[1] || (en ? en.d : s.d) < ctx.window[0])) { log(`AI: bỏ "${title}" (${e.start} – ${e.end}) vì không giao với phiên bản`); continue; }
    const rewards = [];
    for (const r of Array.isArray(e.rewards) ? e.rewards : []) {
      const name = String(r.name || '').trim();
      if (!name) continue;
      const q = r.qty == null || r.qty === '' ? null : Number(String(r.qty).replace(/[^\d]/g, ''));
      if (q != null && !(Number.isInteger(q) && q > 0 && q < 100000)) { problems.push(`"${title}": số lượng ${name} không hợp lệ (${r.qty})`); continue; }
      rewards.push({ name, qty: q });
    }
    if (events.some(x => norm(x.title) === norm(title))) continue;
    events.push({ title, start: s.d, end: en ? en.d : null, timed: s.timed && (!en || en.timed), rewards, summary: typeof e.summary === 'string' ? e.summary.trim().slice(0, 400) : '' });
  }
  if (!events.length) problems.push('không đọc được event nào');
  return { problems, events };
}

// what has to match between the two Haiku answers: titles, dates, currency amounts
export const signature = events => events.map(e => [norm(e.title), +e.start, e.end ? +e.end : 0, e.rewards.filter(r => PULL_CURRENCY_EXACT_RE.test(r.name.trim())).map(r => r.qty).sort().join('+')].join('|')).sort().join('\n');

export const keyOf = urls => createHash('sha1').update(urls.join('|')).digest('hex').slice(0, 16);

// Returns a usable cache entry or null when extraction should run.
// Successful entries (including legacy ones without urlsHash) stay valid; failed entries cool down for failTtlMs
// unless the post title or image URLs changed.
export function getCachedExtraction(cache, key, { title, urls, now = Date.now(), failTtlMs = FAIL_RETRY_DAYS * 864e5 } = {}) {
  const entry = cache?.[key];
  if (!entry || typeof entry !== 'object') return null;
  if (entry.ok !== false) return entry;
  if (title && entry.title && entry.title !== title) return null;
  if (urls && entry.urlsHash && entry.urlsHash !== keyOf(urls)) return null;
  const at = Date.parse(entry.at);
  if (!Number.isFinite(at)) return null;
  const nowMs = now instanceof Date ? +now : +now;
  return nowMs - at < failTtlMs ? entry : null;
}

export function recordExtraction(cache, key, { chosen, by = null, title = '', urls = [], tries = [], now = new Date() }) {
  const nowIso = (now instanceof Date ? now : new Date(now)).toISOString();
  const out = {
    ok: !!chosen,
    by,
    title,
    at: nowIso,
    events: (chosen || []).map(e => ({ ...e, start: isoVN(e.start), end: e.end ? isoVN(e.end) : null })),
    tries,
    ...(chosen ? {} : { urlsHash: keyOf(urls) })
  };
  if (cache) cache[key] = out;
  return out;
}

export async function extractPictures({ key, title, urls, ctx, sharp, cache, now = new Date(), failTtlMs = FAIL_RETRY_DAYS * 864e5, ask = askJson, prepare: prepareFn = prepare }) {
  const hit = getCachedExtraction(cache, key, { title, urls, now, failTtlMs });
  if (hit) return { ...hit, cached: true };
  const { dir, files } = await prepareFn(urls, sharp);
  const prompt = PROMPT(title, files);
  const tries = [];
  try {
    const [a, b] = await Promise.allSettled([ask(HAIKU, prompt, dir), ask(HAIKU, prompt, dir)]);
    let noAnswer = [a, b].some(x => x.status === 'rejected' && !x.reason?.answered);
    const ca = a.status === 'fulfilled' ? clean(a.value.data, ctx) : { problems: [String(a.reason?.message || a.reason)], events: [] };
    const cb = b.status === 'fulfilled' ? clean(b.value.data, ctx) : { problems: [String(b.reason?.message || b.reason)], events: [] };
    tries.push({ model: 'haiku-1', problems: ca.problems }, { model: 'haiku-2', problems: cb.problems });
    let chosen = null, by = null;
    if (!ca.problems.length && !cb.problems.length && signature(ca.events) === signature(cb.events)) { chosen = ca.events; by = 'haiku'; }
    // nobody could be reached: asking a third time only spends the run's time
    else if ([a, b].every(x => x.status === 'rejected' && !x.reason?.answered)) log(`AI: không gọi được cho "${title}", để lượt sau`);
    else {
      log(`AI: Haiku chưa chắc chắn cho "${title}" (${[...ca.problems, ...cb.problems].slice(0, 3).join('; ') || 'hai lần trả lời khác nhau'}), gọi Sonnet`);
      try {
        const s = await ask(SONNET, prompt, dir), cs = clean(s.data, ctx);
        tries.push({ model: 'sonnet', problems: cs.problems });
        if (!cs.problems.length) { chosen = cs.events; by = 'sonnet'; }
      } catch (e) { if (!e.answered) noAnswer = true; tries.push({ model: 'sonnet', problems: [e.message] }); }
    }
    // missing CLI, quota, network, timeout: nothing is cached, the next run asks again
    return recordExtraction(!chosen && noAnswer ? null : cache, key, { chosen, by, title, urls, tries, now });
  } finally { if (dir) await rm(dir, { recursive: true, force: true }); }
}
