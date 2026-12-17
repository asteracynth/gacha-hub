// TFT: patches ship with League of Legends patches. Riot publishes the year's schedule (Pacific Time)
// and TFT patch notes appear the day before a patch goes live.
import { http, htmlToText, isoVN } from '../lib/util.mjs';

const SCHEDULE = 'https://support-leagueoflegends.riotgames.com/hc/en-us/articles/360018987893-Patch-Schedule-League-of-Legends';
const NEWS = 'https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/';
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
// patches go live on a Wednesday (PT) morning; taken as 17:00 UTC, i.e. midnight in Vietnam
const SET_DAYS = 120; // a Set lasts about four months
const liveAt = (y, m, d) => new Date(Date.UTC(y, m - 1, d, 17, 0));

export async function crawlRiot() {
  const sched = htmlToText(await http(SCHEDULE, { as: 'text' }));
  const days = [...sched.matchAll(/(\d{2}\.\d{2})\s*\|\s*(\w+) (\d{1,2}), (\d{4})/g)].map(m => ({ lol: m[1], at: liveAt(+m[4], MONTHS[m[2].toLowerCase()], +m[3]) })).filter(x => !isNaN(x.at));
  const newsHtml = await http(NEWS, { as: 'text' });
  const art = (newsHtml.match(/https:\/\/cmsassets\.rgpub\.io\/[^"'\s\\]+?news_live\/[^"'\s\\]+?1920x1080\.jpg/) || [])[0] || '';
  const lines = htmlToText(newsHtml).split('\n').map(s => s.trim()).filter(Boolean);
  const notes = [];
  for (let k = 1; k < lines.length; k++) {
    const m = lines[k].match(/^Teamfight Tactics patch (\d+\.\d+)$/i), d = lines[k - 1].match(/^\d{4}-\d{2}-\d{2}T/) ? new Date(lines[k - 1]) : null;
    if (m && d) notes.push({ v: m[1], notes: d });
  }
  if (!notes.length) throw new Error('không đọc được patch notes TFT');
  notes.sort((a, b) => a.notes - b.notes);
  // a patch goes live the day after its notes; the schedule date is used when one matches
  const start = n => days.find(x => Math.abs(x.at - n.notes) < 3 * 864e5 && x.at >= n.notes - 864e5)?.at || new Date(+n.notes + 22 * 36e5);
  // one bar per Set (patches N.x belong to Set N); the art is the Set overview page's picture
  const items = [], newsAll = await http('https://teamfighttactics.leagueoflegends.com/en-us/news/', { as: 'text' }).catch(() => '');
  const sets = [...new Set(notes.map(n => +n.v.split('.')[0]))];
  for (const set of sets.slice(-2)) {
    const first = notes.find(n => +n.v.split('.')[0] === set), s = start(first);
    const later = notes.find(n => +n.v.split('.')[0] > set);
    const end = later ? start(later) : new Date(+s + SET_DAYS * 864e5);
    if (end < Date.now() - 2 * 864e5) continue;
    const path = (newsAll.match(new RegExp(`/en-us/set-overview/tft-set-${set}-[a-z0-9-]+/`)) || [])[0];
    const name = path ? path.replace(new RegExp(`.*tft-set-${set}-`), '').replace(/\/$/, '').split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(' ') : '';
    let img = '';
    if (path) img = ((await http('https://teamfighttactics.leagueoflegends.com' + path, { as: 'text' }).catch(() => '')).match(/<meta[^>]+property=["']og:image["'][^>]+content=["']([^"']+)["']/i) || [])[1] || '';
    items.push({ id: `tft-s${set}`, game: 'tft', kind: 'patch', title: `Set ${set}${name ? ` "${name}"` : ''}`, start: isoVN(s), end: isoVN(end), src: 'official', img: img || art, url: path ? 'https://teamfighttactics.leagueoflegends.com' + path : NEWS, ...(later ? {} : { approxEnd: true, note: `Ngày kết thúc dự kiến (mỗi Set khoảng ${Math.round(SET_DAYS / 30)} tháng)` }) });
  }
  const articles = extractRiotArticles([newsHtml, newsAll], notes, art);
  return { items, articles, note: `${notes.length} patch notes, lịch ${days.length} patch` };
}

function extractRiotArticles(htmlList, notes = [], fallbackImg = '') {
  const ORIGIN = 'https://teamfighttactics.leagueoflegends.com';
  const slugOf = s => String(s || '').toLowerCase().replace(/^https?:\/\/[^/]+/, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60);
  const byId = new Map();
  const add = rec => {
    if (!rec.title || !rec.url || !rec.date) return;
    const id = rec.id || `tft-riot-${(rec.url !== NEWS ? slugOf(rec.url) : '') || slugOf(rec.title)}`;
    if (!byId.has(id)) byId.set(id, { id, game: 'tft', source: 'Riot Games', ...rec });
  };
  for (const html of htmlList) {
    if (!html) continue;
    const m = html.match(/<script[^>]+id=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i);
    if (!m) continue;
    try {
      const root = JSON.parse(m[1]);
      const stack = [root];
      while (stack.length) {
        const cur = stack.pop();
        if (!cur || typeof cur !== 'object') continue;
        if (Array.isArray(cur)) { for (const x of cur) stack.push(x); continue; }
        const rawUrl = cur.action?.payload?.url || (typeof cur.url === 'string' ? cur.url : '');
        const rawDate = cur.publishedAt || cur.published_at || cur.date;
        if (typeof cur.title === 'string' && typeof rawDate === 'string' && typeof rawUrl === 'string' && /\/news\//i.test(rawUrl)) {
          const url = rawUrl.startsWith('http') ? rawUrl : ORIGIN + (rawUrl.startsWith('/') ? rawUrl : '/' + rawUrl);
          const d = new Date(rawDate);
          if (!isNaN(d)) {
            const img = cur.media?.url || cur.banner?.url || cur.image?.url || '';
            const desc = typeof cur.description === 'string' ? cur.description : cur.description?.body || '';
            add({ title: cur.title.trim(), text: htmlToText(desc), img: /^https?:\/\//.test(img) ? img : '', url, date: d.toISOString() });
          }
        }
        for (const v of Object.values(cur)) if (v && typeof v === 'object') stack.push(v);
      }
    } catch {}
  }
  // Fallback from already-parsed patch notes list when __NEXT_DATA__ is absent or changed.
  const allHtml = htmlList.filter(Boolean).join('\n');
  for (const n of notes.slice(-4)) {
    const vPat = n.v.replace('.', '[-.]');
    const href = (allHtml.match(new RegExp(`href=["'](/en-us/news/[^"']*patch-${vPat}[^"']*)["']`, 'i')) || [])[1];
    const url = href ? ORIGIN + href : NEWS;
    add({ title: `Teamfight Tactics patch ${n.v}`, text: '', img: fallbackImg, url, date: n.notes.toISOString() });
  }
  return [...byId.values()];
}
