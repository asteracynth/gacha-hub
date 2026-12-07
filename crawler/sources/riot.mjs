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
  return { items, note: `${notes.length} patch notes, lịch ${days.length} patch` };
}
