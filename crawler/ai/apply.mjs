// Puts AI-read events into the feed. AI only adds what the notices lack: reward amounts for events
// that already exist (matched by English name and dates) and events not announced yet.
// Official Vietnamese names and exact times from the notices always win.
import { PULL_CURRENCY_RE } from '../lib/currencies.mjs';

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
const slug = s => norm(s).slice(0, 40);
const near = (a, b, days) => Math.abs(new Date(a) - new Date(b)) <= days * 864e5;

// icons without a printed name come back as 'Item', 'Book', 'Dish'…: not worth showing
const GENERIC = /^(items?|books?|dish(es)?|chests?|weapons?|materials?|box(es)?|icons?|rewards?|food|potion|unknown)$/i;
const rewardText = rs => rs.filter(r => !GENERIC.test(r.name.trim())).map(r => `${r.name}${r.qty ? ' ×' + r.qty : ''}`).join(', ');

export function applyAiEvents(items, { game, ver, events, url, by }) {
  let added = 0, filled = 0;
  for (const e of events) {
    const t = norm(e.title);
    // an empty English title must never match (an empty string is "inside" every string); community items keep their own dates
    const match = items.find(i => i.game === game && i.kind === 'event' && !String(i.id).includes('-cal-') && i.src !== 'community' && (() => {
      const te = norm(i.titleEn || ''), tv = norm(i.title);
      return (te.length >= 6 && (te.includes(t.slice(0, 12)) || t.includes(te.slice(0, 12)))) || (tv.length >= 6 && tv.includes(t.slice(0, 12)));
    })() && near(i.start, e.start, 4));
    const reward = rewardText(e.rewards);
    if (match) {
      if (!match.summary && e.summary) match.summary = e.summary;
      const hasAmount = /\d/.test(match.reward || '') && PULL_CURRENCY_RE.test(match.reward || '');
      // a reward list already in Vietnamese (from gameta.gg) is better than the English words read from a picture
      if (reward && !hasAmount && !/[à-ỹ]/i.test(match.reward || '')) { match.reward = reward; match.free = e.rewards.some(r => PULL_CURRENCY_RE.test(r.name)) || match.free; match.rewardBy = by; filled++; }
      // a reward written by an earlier AI run that only named generic icons is cleared
      else if (match.rewardBy && !hasAmount && !reward) { delete match.reward; delete match.rewardBy; }
      if (match.src !== 'official') { match.start = e.start; if (e.end) match.end = e.end; match.titleEn = e.title; match.src = 'official'; match.url = url; }
      continue;
    }
    if (!e.end) continue;
    const id = `${game}-cal-${ver || 'x'}-${slug(e.title)}`;
    const item = { id, game, kind: 'event', title: e.title, titleEn: e.title, start: e.start, end: e.end, src: 'official', url, rewardBy: by, ...(e.summary ? { summary: e.summary } : {}) };
    if (!e.timed) item.approxStart = true;
    if (reward) { item.reward = reward; item.free = e.rewards.some(r => PULL_CURRENCY_RE.test(r.name)); }
    const old = items.findIndex(i => i.id === id);
    // replaced whole (keeps only the downloaded art), so an old reward never lingers
    if (old >= 0) items[old] = { ...item, img: items[old].img, imgSrc: items[old].imgSrc }; else { items.push(item); added++; }
  }
  return { added, filled };
}
