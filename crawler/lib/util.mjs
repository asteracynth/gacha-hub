// Shared helpers: HTTP with retry, HTML to text, server-time parsing, date-range extraction.

export const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';

export async function http(url, { headers = {}, as = 'json', timeout = 25000, tries = 3 } = {}) {
  let last;
  for (let k = 0; k < tries; k++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', ...headers }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
      if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
      if (as === 'json') return await r.json();
      if (as === 'buf') return { buf: Buffer.from(await r.arrayBuffer()), type: r.headers.get('content-type') || '' };
      return await r.text();
    } catch (e) {
      last = e;
      if (/HTTP 4\d\d/.test(e.message)) break;
      await new Promise(res => setTimeout(res, 1500 * (k + 1)));
    }
  }
  throw last;
}

const ENT = { nbsp: ' ', amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", ndash: '–', mdash: '—', hellip: '…', times: '×' };
export function htmlToText(html) {
  return String(html || '')
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, '')
    .replace(/<\/(td|th)>/gi, ' | ')
    .replace(/<(br|\/p|\/tr|\/li|\/div|\/h\d)\b[^>]*>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(#\d+|#x[0-9a-f]+|\w+);/gi, (m, e) => e[0] === '#' ? String.fromCodePoint(e[1] === 'x' ? parseInt(e.slice(2), 16) : +e.slice(1)) : (ENT[e] ?? m))
    .replace(/<\/?(t|span|font|b|i|u|strong|em)\b[^>]*>/gi, '') // time and style tags that were HTML-escaped in the source
    .replace(/[ \t]+/g, ' ')
    .replace(/ *\n */g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

// Times from HoYoverse Asia servers are UTC+8. Store everything as ISO +07:00 (Vietnam).
const pad = n => String(n).padStart(2, '0');
export function isoVN(date) {
  const v = new Date(+date + 7 * 36e5);
  return `${v.getUTCFullYear()}-${pad(v.getUTCMonth() + 1)}-${pad(v.getUTCDate())}T${pad(v.getUTCHours())}:${pad(v.getUTCMinutes())}:00+07:00`;
}
export function fromServer(y, mo, d, h = 0, mi = 0, s = 0, offset = 8) {
  return new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s) - offset * 36e5);
}
// "2026-12-15 14:59:59" or "2026/12/15 14:59"
export function parseServer(str, offset = 8) {
  const m = String(str || '').match(/(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{2})(?::(\d{2}))?)?/);
  return m ? fromServer(m[1], m[2], m[3], m[4] || 0, m[5] || 0, m[6] || 0, offset) : null;
}

const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
const DATE_RE = String.raw`(?:(\d{4})[/-](\d{1,2})[/-](\d{1,2})(?:\s+(\d{1,2}):(\d{2})(?::(\d{2}))?)?|(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2}),? (\d{4})(?:,? (?:at )?(\d{1,2}):(\d{2})(?::\d{2})?)?)`;
const AFTER_RE = String.raw`(?:(?:(?:after|following) (?:the )?)?Version (\d+\.\d+)(?: update| Update)|(?:after|following) (?:the )?Version (\d+\.\d+)|Sau khi cập nhật phiên bản (\d+\.\d+))`;
function dateFrom(m, i, offset) {
  if (m[i]) return { d: fromServer(m[i], m[i + 1], m[i + 2], m[i + 3] || 0, m[i + 4] || 0, m[i + 5] || 0, offset), timed: !!m[i + 3] };
  if (m[i + 6]) return { d: fromServer(m[i + 8], MONTHS[m[i + 6].toLowerCase().slice(0, 3)], m[i + 7], m[i + 9] || 0, m[i + 10] || 0, 0, offset), timed: !!m[i + 9] };
  return null;
}
// Finds "<start> – <end>" near a Duration heading. start can be a date or "After the Version X update".
export function findRange(text, { offset = 8 } = {}) {
  const t = String(text || '');
  const sep = String.raw`\s*(?:–|-|—|~|to|until)\s*`;
  const re = new RegExp(`(?:${AFTER_RE}|${DATE_RE})${sep}${DATE_RE}`, 'i');
  const anchors = [...t.matchAll(/Duration|Period|Event Time|Available|Wish Duration|Thời Gian|✦Duration✦/gi)].map(m => m.index);
  for (const from of [...anchors, 0]) {
    const m = t.slice(from, from === 0 ? undefined : from + 400).match(re);
    if (!m) continue;
    const after = m[1] || m[2] || m[3] || null;
    const start = after ? null : dateFrom(m, 4, offset);
    const end = dateFrom(m, 15, offset);
    if (!end) continue;
    if (end.d && !end.timed) end.d = new Date(+end.d + (24 * 36e5 - 60e3)); // date only: end of that day
    return { afterVersion: after, start: start && start.d, end: end.d };
  }
  return null;
}

export const sleep = ms => new Promise(r => setTimeout(r, ms));
export const uniq = a => [...new Set(a.filter(Boolean))];
export function log(...a) { console.log(new Date().toISOString().slice(11, 19), ...a); }

// Pictures of a notice with the text around each one: [{ src, before, after }]
export function picturesWithText(html) {
  const parts = String(html || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').split(/(<img[^>]+>)/i), out = [];
  let since = 0; // text between the previous picture and this one
  parts.forEach((p, k) => { const m = p.match(/<img[^>]+src=["'](https:[^"']+)["']/i); if (m) { out.push({ src: m[1], before: htmlToText(parts.slice(since, k).join('')), after: htmlToText(parts[k + 1] || '').slice(0, 400) }); since = k + 1; } });
  return out;
}

// Recursively strips internal keys starting with '_' from plain objects/arrays before writing public JSON.
export function stripInternalKeys(value) {
  if (Array.isArray(value)) return value.map(stripInternalKeys);
  if (value && typeof value === 'object') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (k.startsWith('_')) continue;
      out[k] = stripInternalKeys(v);
    }
    return out;
  }
  return value;
}

// Finds dotted paths of any internal keys starting with '_' inside a JSON-like structure.
export function findInternalKeys(value, path = '') {
  const hits = [];
  if (Array.isArray(value)) {
    value.forEach((v, idx) => hits.push(...findInternalKeys(v, `${path}[${idx}]`)));
  } else if (value && typeof value === 'object') {
    for (const [k, v] of Object.entries(value)) {
      const p = path ? `${path}.${k}` : k;
      if (k.startsWith('_')) hits.push(p);
      else hits.push(...findInternalKeys(v, p));
    }
  }
  return hits;
}
