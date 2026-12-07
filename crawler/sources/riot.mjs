// TFT: patches ship with League of Legends patches. Riot publishes the year's schedule (Pacific Time)
// and TFT patch notes appear the day before a patch goes live.
import { http, htmlToText, isoVN } from '../lib/util.mjs';

const SCHEDULE = 'https://support-leagueoflegends.riotgames.com/hc/en-us/articles/360018987893-Patch-Schedule-League-of-Legends';
const NEWS = 'https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/';
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
// patches go live on a Wednesday (PT) morning; taken as 17:00 UTC, i.e. midnight in Vietnam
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
  const items = [];
  const recent = notes.slice(-3);
  recent.forEach((n, k) => {
    const s = start(n), next = recent[k + 1] ? start(recent[k + 1]) : days.find(x => x.at - s > 6 * 864e5)?.at || new Date(+s + 14 * 864e5);
    items.push({ id: `tft-v${n.v}`, game: 'tft', kind: 'patch', img: k === recent.length - 1 ? art : '', title: `Patch ${n.v}`, start: isoVN(s), end: isoVN(next), src: 'official', url: NEWS });
  });
  // the next patch, from the published schedule
  const last = recent[recent.length - 1], ls = start(last);
  const nx = days.find(x => x.at - ls > 6 * 864e5);
  if (nx) {
    const [a, b] = last.v.split('.').map(Number), after = days.find(x => x.at - nx.at > 6 * 864e5)?.at || new Date(+nx.at + 14 * 864e5);
    items.push({ id: `tft-v${a}.${b + 1}`, game: 'tft', kind: 'patch', title: `Patch ${a}.${b + 1}`, start: isoVN(nx.at), end: isoVN(after), src: 'official', predicted: true, note: `Theo lịch patch của Riot (LMHT ${nx.lol}); số patch TFT là dự đoán`, url: SCHEDULE });
  }
  return { items, note: `${notes.length} patch notes, lịch ${days.length} patch` };
}
