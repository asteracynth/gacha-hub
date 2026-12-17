// Petit Planet events from gameta.gg (fan-made wiki, Vietnamese). robots.txt allows the page (only /api/ is
// closed). Only facts are read: event name, dates, reward names, link. Pictures stay on their site.
// Dates have no hour or year: a day in server time (UTC+8), the year chosen closest to today.
import { http, htmlToText, fromServer, isoVN, log, sleep } from '../lib/util.mjs';

const ORIGIN = 'https://gameta.gg', PAGE = `${ORIGIN}/petit-planet/vi/events/`;
const strip = s => htmlToText(String(s).replace(/<svg[\s\S]*?<\/svg>/g, '')).replace(/\s+/g, ' ').trim();
const slug = t => String(t).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 48);

// "4 thg 12" -> the date closest to now, in server time at hh:mm
function day(d, m, now, h = 0, mi = 0) {
  const y = now.getUTCFullYear();
  return [y - 1, y, y + 1].map(Y => fromServer(Y, m, d, h, mi)).sort((a, b) => Math.abs(a - now) - Math.abs(b - now))[0];
}
function whenOf(text, now) {
  const t = text.replace(/\s+/g, ' ');
  let m = t.match(/(\d{1,2}) thg (\d{1,2}) [–-] (\d{1,2}) thg (\d{1,2})/);
  if (m) { const s = day(+m[1], +m[2], now); let e = day(+m[3], +m[4], now, 23, 59); if (e < s) e = fromServer(e.getUTCFullYear() + 8 * 0 + 1, +m[4], +m[3], 23, 59); return { start: s, end: e }; }
  m = t.match(/Đến (\d{1,2}) thg (\d{1,2})/);
  if (m) return { end: day(+m[1], +m[2], now, 23, 59) };
  m = t.match(/Từ (\d{1,2}) thg (\d{1,2})/);
  if (m) return { start: day(+m[1], +m[2], now), open: /nhận hết phần thưởng/i.test(t) };
  return {};
}
// dd/mm of a server-time (UTC+8) moment
const dm = d => { const v = new Date(+d + 8 * 36e5).toISOString(); return `${v.slice(8, 10)}/${v.slice(5, 7)}`; };
const QTY_RE = /\d+(?:(?:\.\d{3})+(?:,\d+)?|(?:,\d{3})+(?:\.\d+)?|[.,]\d+)?/;
export function rewardsOf(chunk) {
  const out = [];
  const re = new RegExp(`<span class="evri" title="([^"]*)">[\\s\\S]*?(?:<i>×?\\s*(${QTY_RE.source})\\s*<\\/i>)?\\s*<\\/span>`, 'g');
  for (const m of String(chunk || '').matchAll(re)) out.push(`${strip(m[1])}${m[2] ? ' ×' + m[2] : ''}`);
  const more = (String(chunk || '').match(/<span class="evmore"[^>]*>\+(\d+)/) || [])[1];
  return { list: out, more: more ? +more : 0 };
}

export async function crawlGameta(game, now = new Date()) {
  if (game !== 'pp') throw new Error('gameta chỉ dùng cho Petit Planet');
  const html = await http(PAGE, { as: 'text' });
  const chunks = html.split('<div class="evrow">').slice(1).map(c => c.split('</section>')[0]);
  if (!chunks.length) throw new Error('không thấy danh sách sự kiện (trang đổi cấu trúc?)');
  const items = [], floating = [];
  for (const c of chunks) {
    const title = strip((c.match(/<h3>([\s\S]*?)<\/h3>/) || [])[1] || '');
    if (!title) continue;
    const href = (c.match(/<h3><a href="([^"]+)"/) || [])[1];
    const status = (c.match(/<b class="st-(\w+)"/) || [])[1] || '';
    const w = whenOf(strip((c.match(/<span class="evwh">([\s\S]*?)<\/span><!---->/) || c.match(/<span class="evwh">([\s\S]*?)<\/span>/) || [])[1] || ''), now);
    const rw = rewardsOf(c.split('<div class="evrow">')[0]);
    const reward = rw.list.slice(0, 5).join(', ') + (rw.list.length > 5 || rw.more ? ` và ${Math.max(0, rw.list.length - 5) + rw.more} món khác` : '');
    const url = href ? ORIGIN + href : undefined;
    const id = `pp-gm-${slug(title)}`;
    if (/^(end|ended|past|done)/.test(status) || /Đã kết thúc/.test(strip(c.split('</span>')[0] + (c.match(/<span class="evwh">[\s\S]*?<\/span>/) || [''])[0]))) continue; // already over
    if (w.start && w.end) items.push({ id, game, kind: 'event', title, start: isoVN(w.start), end: isoVN(w.end), src: 'community', approxStart: true, free: true, ...(reward ? { reward } : {}), ...(url ? { url } : {}), note: 'Ngày theo trang cộng đồng gameta.gg, chưa rõ giờ cụ thể.', _detail: href });
    else if (w.end) { // only the end is known: it started already
      items.push({ id, game, kind: 'event', title, start: isoVN(new Date(Math.min(+now, +w.end - 864e5))), end: isoVN(w.end), src: 'community', approxStart: true, free: true, ...(reward ? { reward } : {}), ...(url ? { url } : {}), note: 'Ngày theo trang cộng đồng gameta.gg, chưa rõ giờ cụ thể.', _detail: href });
    } else floating.push({ id, game, title, ...(reward ? { reward } : {}), ...(url ? { url } : {}), when: w.open ? `Từ ${dm(w.start)}, kéo dài đến khi nhận hết phần thưởng` : 'Chưa công bố ngày', _detail: href });
  }
  // description and how to take part, from each event's own page (a few pages, spaced out)
  for (const it of [...items, ...floating]) {
    if (!it._detail) { delete it._detail; continue; }
    try {
      await sleep(700);
      const d = await http(ORIGIN + it._detail, { as: 'text' });
      const meta = strip((d.match(/<meta name="description" content="([^"]*)"/) || [])[1] || '');
      const t = strip(d.replace(/<nav[\s\S]*?<\/nav>|<header[\s\S]*?<\/header>|<footer[\s\S]*?<\/footer>/g, ''));
      const how = (t.match(/Cách tham gia[\s\S]{0,1800}?(?=Cả \d+ phần thưởng|$)/) || [])[0] || '';
      const text = `${meta}\n${how}`.trim();
      if (text.length > 60) it._text = text.slice(0, 2400);
    } catch (e) { log('gameta chi tiết lỗi', it.title, e.message); }
    delete it._detail;
  }
  return { items, floating, note: `${items.length} sự kiện có ngày, ${floating.length} chưa có ngày hoặc không hạn` };
}
