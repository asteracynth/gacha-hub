// Identity V official English site (idv.easebar.com -> idv.163.com/en). The news list is server-rendered HTML and each
// weekly "Maintenance Update" post is really the patch notes: it lists the running events with "Event Period: A - B".
// Times on the page are UTC+8 ("(after maintenance)" = once the weekly update is live, about 11:00).
import { http, htmlToText, fromServer, isoVN } from '../lib/util.mjs';
import { statedReward } from './event-rewards.mjs';
import { PULL_CURRENCY_RE } from '../lib/currencies.mjs';

export const IDV_NEWS_URL = 'https://idv.easebar.com/news.html';
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const AFTER_MAINT_HOUR = 11, BEFORE_MAINT_HOUR = 8;

// <li><a href=URL title=T><span class="name">T</span><span class="date">YYYY-MM-DD</span></a></li>
export function parseIdvNewsList(html) {
  const out = [];
  for (const m of String(html || '').matchAll(/<a\s+href="(https:\/\/idv\.163\.com\/en\/news\/[^"]+)"[^>]*>\s*<span class="name">([\s\S]*?)<\/span>\s*<span class="date">(\d{4}-\d{2}-\d{2})<\/span>/g)) {
    out.push({ url: m[1], title: htmlToText(m[2]), date: m[3], section: (m[1].match(/\/news\/(\w+)\//) || [])[1] || '' });
  }
  return out.sort((a, b) => b.date.localeCompare(a.date));
}

const DATE_RE = /([A-Z][a-z]+) (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?(?:,? (\d{1,2}):(\d{2}))?([^-–—]*)/g;
// "December 17, 2026 (after maintenance) - January 6, 2027, 23:59", "After maintenance on December 17, 2026 - January 6, 2027",
// "December 28 - January 6, 2027" (year missing on the first date: taken from the end date, one year back if that overshoots)
export function parsePeriod(s, ctxYear = new Date().getUTCFullYear()) {
  const str = String(s || '');
  const ds = [...str.matchAll(DATE_RE)].filter(m => MONTHS[m[1].toLowerCase()]);
  if (ds.length < 2) return null;
  const parse = (m, isEnd, year, lead) => {
    const note = m[6] || '';
    let h = m[4], mi = m[5];
    if (h == null) {
      if (/after maintenance/i.test(note) || /after maintenance/i.test(lead)) [h, mi] = [AFTER_MAINT_HOUR, 0];
      else if (/before maintenance/i.test(note)) [h, mi] = [BEFORE_MAINT_HOUR, 0];
      else [h, mi] = isEnd ? [23, 59] : [0, 0];
    }
    return fromServer(year, MONTHS[m[1].toLowerCase()], m[2], h, mi);
  };
  const last = ds[ds.length - 1], first = ds[0];
  const endYear = +(last[3] || first[3] || ctxYear);
  const end = parse(last, true, endYear, '');
  let start = parse(first, false, +(first[3] || endYear), str.slice(0, first.index));
  if (!first[3] && start > end) start = parse(first, false, endYear - 1, str.slice(0, first.index));
  return end >= start ? { start, end } : null;
}

const LABEL_RE = /^(?:Second Round|Event Period|Availability|Discount Period|Returning Period|Return Availability|Tournament Prediction Period|Match Results Prediction Period|Character Free-to-Use Period)\b/i;
const GENERIC_HEADING_RE = /^(?:About|Introduction|Rules?|Rewards?|How to Play|Event|Events|Event Details|Details|Story|Notice|Note|Shop|Gameplay)$/i;
const isHeading = l => l.length <= 80 && !/[.!?]$/.test(l) && !/^[^:]{1,40}:\s*\S/.test(l) && !LABEL_RE.test(l) && !GENERIC_HEADING_RE.test(l) && !/^\[.*\] /.test(l);

// lines = visible text lines of the article. Returns [{ title, start, end, desc }]
export function extractIdvEvents(lines, { year } = {}) {
  const found = [];
  let prev = null;
  lines.forEach((line, i) => {
    const m = line.match(/^Event Period\s*:\s*(.+)$/i);
    const p = m && parsePeriod(m[1], year);
    if (!p) return;
    let heading = null, descIdx = -1;
    for (let k = i - 1; k >= Math.max(0, i - 15); k--) {
      if (/^Event Period\s*:/i.test(lines[k])) { if (descIdx >= 0 && prev) heading = prev.heading; break; } // do not read into the previous event; events of one section share its heading
      if (LABEL_RE.test(lines[k]) || /^[^:]{1,40}:\s*\S/.test(lines[k])) continue;
      if (isHeading(lines[k])) { heading = lines[k]; break; }
      if (descIdx < 0) descIdx = k;
    }
    if (!heading) return;
    let desc = descIdx >= 0 ? lines[descIdx] : '';
    const nx = lines[i + 1];
    if (!desc && nx && !LABEL_RE.test(nx) && (nx.length > 80 || /[.!?]$/.test(nx))) desc = nx; // description placed after the period
    prev = { heading };
    found.push({ heading: heading.replace(/\s+(?:Begins|Now Live|Is Live)$/i, ''), desc, ...p });
  });
  const count = {};
  for (const f of found) count[f.heading] = (count[f.heading] || 0) + 1;
  return found.map(f => {
    const who = (count[f.heading] > 1 || /^Character Day$/i.test(f.heading)) ? (f.desc.match(/^([^’'(]{2,40}?)(?:’s|'s|’|')\s/) || [])[1] : '';
    return { title: who ? `${f.heading} (${who})` : f.heading, start: f.start, end: f.end, desc: f.desc };
  });
}

export function articleLines(html) {
  const body = String(html || '').match(/Dear Visitors[\s\S]*/)?.[0] || htmlToText(html);
  return htmlToText(body).split('\n').map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);
}

const slug = t => t.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const dayId = d => isoVN(d).slice(0, 10).replace(/-/g, '');

// posts = [{ url, title, date, html }] (newest first). Returns { items, articles } for events still running or starting soon.
export function buildIdvOfficial(posts, now = new Date()) {
  const items = new Map(), articles = [];
  for (const post of posts) {
    for (const e of extractIdvEvents(articleLines(post.html), { year: +post.date.slice(0, 4) })) {
      if (e.end < now - 2 * 864e5 || e.start - now > 120 * 864e5) continue;
      const key = `${slug(e.title)}-${dayId(e.start)}`;
      if (items.has(key)) continue; // newest post wins
      const reward = statedReward(e.desc);
      items.set(key, { ...(reward ? { reward, free: PULL_CURRENCY_RE.test(reward) } : {}), id: `idv-off-${key}`, game: 'idv', kind: 'event', title: e.title, start: isoVN(e.start), end: isoVN(e.end), src: 'official', url: post.url, _text: e.desc.slice(0, 3000) });
      articles.push({ id: `idv-off-${key}`, game: 'idv', tag: 'event', title: e.title, text: `${e.desc} (${isoVN(e.start).slice(0, 10)} – ${isoVN(e.end).slice(0, 10)})`.trim(), url: post.url, date: new Date(`${post.date}T08:00:00+08:00`).toISOString(), source: 'Identity V (chính thức)' });
    }
  }
  return { items: [...items.values()], articles };
}

export async function crawlIdvOfficial({ now = new Date(), maxPosts = 6, maxAgeDays = 35 } = {}) {
  const list = parseIdvNewsList(await http(IDV_NEWS_URL, { as: 'text' }));
  if (!list.length) throw new Error('trang tin chính thức không có bài nào (đổi cấu trúc?)');
  const recent = list.filter(p => now - new Date(`${p.date}T12:00:00+08:00`) < maxAgeDays * 864e5).slice(0, maxPosts);
  const posts = [];
  const errs = [];
  for (const p of recent) {
    try { posts.push({ ...p, html: await http(p.url, { as: 'text' }) }); } catch (e) { errs.push(e.message); }
  }
  if (recent.length && !posts.length) throw new Error(`không đọc được bài nào: ${errs[0]}`);
  return { ...buildIdvOfficial(posts, now), posts: posts.length, failed: errs.length };
}
