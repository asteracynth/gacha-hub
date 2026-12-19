// Identity V: seasons come from the Identity V wiki (community tier); events come from the official English news
// posts (idv-official.mjs; the wiki lags weeks behind) plus the wiki's "<year> Events" category. Only seasons and events are tracked.
import { http, fromServer, isoVN } from '../lib/util.mjs';
import { crawlIdvOfficial } from './idv-official.mjs';

const API = 'https://id5.fandom.com/api.php';
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const wiki = t => `https://id5.fandom.com/wiki/${encodeURIComponent(t.replace(/ /g, '_'))}`;
// "November 19th - December 9th, 2026", "December 7th, 2026", "November 19th, 2026 - January 7th, 2027"
function dateRange(s) {
  const re = /(January|February|March|April|May|June|July|August|September|October|November|December) (\d{1,2})(?:st|nd|rd|th)?(?:,? (\d{4}))?/gi;
  const ds = [...String(s || '').matchAll(re)];
  if (!ds.length) return null;
  const year = +((String(s).match(/\d{4}/g) || []).pop());
  const mk = (m, endOfDay) => { const y = +(m[3] || year); return y ? fromServer(y, MONTHS[m[1].toLowerCase()], m[2], endOfDay ? 23 : 0, endOfDay ? 59 : 0) : null; };
  let a = mk(ds[0], false), b = mk(ds[ds.length - 1], true);
  if (a && b && b < a && !ds[0][3]) a = fromServer(year - 1, MONTHS[ds[0][1].toLowerCase()], ds[0][2]); // Dec – Jan
  return a && b ? { start: a, end: b } : null;
}
async function contents(titles) {
  const r = await http(`${API}?action=query&prop=revisions&rvprop=content&rvslots=main&format=json&titles=${encodeURIComponent(titles.join('|'))}`);
  return Object.values(r.query?.pages || {}).map(p => ({ title: p.title, text: p.revisions?.[0]?.slots?.main?.['*'] || '' }));
}

async function crawlWiki(now) {
  const items = [];
  // current season: the highest "Season N" page
  const ap = await http(`${API}?action=query&list=allpages&apprefix=Season%20&aplimit=500&format=json`);
  const nums = (ap.query?.allpages || []).map(p => +(p.title.match(/^Season (\d+)$/) || [])[1]).filter(Boolean).sort((a, b) => b - a);
  for (const n of nums.slice(0, 2)) {
    const [{ text }] = await contents([`Season ${n}`]);
    const s = text.match(/started on (\w+ \d{1,2}(?:st|nd|rd|th)?, \d{4})/i) || text.match(/will start on (\w+ \d{1,2}(?:st|nd|rd|th)?, \d{4})/i);
    const e = text.match(/(?:end|ended) on (\w+ \d{1,2}(?:st|nd|rd|th)?, \d{4})/i);
    const sd = s && dateRange(s[1]), ed = e && dateRange(e[1]);
    if (!sd) continue;
    const start = sd.start, end = ed ? ed.end : new Date(+start + 70 * 864e5);
    const pi = await http(`${API}?action=query&titles=${encodeURIComponent('Season ' + n)}&prop=pageimages&piprop=original&format=json`).catch(() => null);
    const poster = Object.values(pi?.query?.pages || {})[0]?.original?.source || '';
    items.push({ id: `idv-s${n}`, game: 'idv', kind: 'patch', imgSrc: poster || undefined, referer: poster ? 'https://id5.fandom.com/' : undefined, title: `Mùa ${n}`, start: isoVN(start), end: isoVN(end), src: 'wiki', url: wiki(`Season ${n}`), ...(ed ? {} : { predicted: true, approxEnd: true, note: 'Ngày kết thúc dự đoán (mùa thường 60–70 ngày)' }) });
  }
  // events of this year and the next: pages in "Category:<year> Events" with a date field
  for (const y of [now.getUTCFullYear(), now.getUTCFullYear() + 1]) {
    const c = await http(`${API}?action=query&list=categorymembers&cmtitle=Category:${y}%20Events&cmlimit=100&cmsort=timestamp&cmdir=desc&format=json`).catch(() => null);
    const titles = (c?.query?.categorymembers || []).map(m => m.title).slice(0, 40);
    for (let k = 0; k < titles.length; k += 20) {
      for (const p of await contents(titles.slice(k, k + 20))) {
        const d = dateRange((p.text.match(/\|\s*date\s*=\s*([^\n|]+)/) || [])[1]);
        if (!d || d.end < now - 2 * 864e5 || d.start - now > 120 * 864e5) continue;
        const title = p.title.replace(/\/\d{4}$/, '');
        // plain text of the page for the summary step (markup removed)
        const plain = p.text.replace(/\{\{[\s\S]*?\}\}/g, ' ').replace(/\[\[(?:[^\]|]*\|)?([^\]]*)\]\]/g, '$1').replace(/<[^>]+>|'''?|==+/g, ' ').replace(/\s+/g, ' ').trim();
        items.push({ id: `idv-wiki-${p.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, game: 'idv', kind: 'event', title, start: isoVN(d.start), end: isoVN(d.end), src: 'wiki', url: wiki(p.title), approxStart: true, _text: plain.slice(0, 3000) });
      }
    }
  }
  return items;
}

const STOP = new Set(['event', 'events', 'part', 'crossover', 'festival', 'the', 'and', 'with', 'identity']);
const words = t => new Set(String(t || '').toLowerCase().match(/[a-z]{4,}/g)?.filter(w => !STOP.has(w)) || []);
// same event on the wiki and on the official site: same title, or dates within a day and a shared keyword
export function sameEvent(a, b) {
  if (normTitle(a.title) === normTitle(b.title)) return true;
  const near = (x, y) => Math.abs(+new Date(x) - +new Date(y)) <= 864e5;
  if (!near(a.start, b.start) || !near(a.end, b.end)) return false;
  const wb = words(b.title);
  return [...words(a.title)].some(w => wb.has(w));
}
const normTitle = t => String(t || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export async function crawlIdv({ now = new Date() } = {}) {
  const errs = [];
  const wiki = await crawlWiki(now).catch(e => { errs.push(`wiki: ${e.message}`); return []; });
  const off = await crawlIdvOfficial({ now }).catch(e => { errs.push(`trang chính thức: ${e.message}`); return { items: [], articles: [], posts: 0 }; });
  const items = [...wiki.filter(i => i.kind !== 'event' || !off.items.some(o => sameEvent(i, o))), ...off.items];
  if (!items.length) throw new Error(`không đọc được mùa hay event nào (${errs.join('; ') || 'nguồn trả rỗng'})`);
  const events = items.filter(i => i.kind === 'event').length;
  return {
    items, articles: off.articles,
    // Identity V always has an event running; an empty list means the source or its parser broke, not "no events"
    warn: !events ? 'không thấy event nào đang/sắp diễn ra (nguồn có thể đã đổi cấu trúc)' : errs.join('; '),
    note: `${items.filter(i => i.kind === 'patch').length} mùa, ${events} event (${off.items.length} từ trang chính thức, ${off.posts} bài), ${off.articles.length} bài tin${errs.length ? `; lỗi: ${errs.join('; ')}` : ''}`
  };
}
