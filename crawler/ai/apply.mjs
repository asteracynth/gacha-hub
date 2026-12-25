// Puts AI-read events into the feed. AI only adds what the notices lack: reward amounts for events
// that already exist (matched by English name and dates) and events not announced yet.
// Official Vietnamese names and exact times from the notices always win.
import { PULL_CURRENCY_RE } from '../lib/currencies.mjs';
import { isPaidEvent } from '../sources/hoyo-ann.mjs';

const norm = s => String(s || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
const slug = s => norm(s).slice(0, 40);
const near = (a, b, days) => Math.abs(new Date(a) - new Date(b)) <= days * 864e5;

// icons without a printed name come back as 'Item', 'Book', 'Dish'…: not worth showing
const GENERIC = /^(items?|books?|dish(es)?|chests?|weapons?|materials?|box(es)?|icons?|rewards?|food|potion|unknown)$/i;
const rewardText = rs => rs.filter(r => !GENERIC.test(r.name.trim())).map(r => `${r.name}${r.qty ? ' ×' + r.qty : ''}`).join(', ');

// strip generic release words so only proper outfit / furniture names remain
// whole words only (' star ' is not inside ' starsea call ')
const words = s => ` ${String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()} `;
const COSMETIC_RE = /\b(outfits?|furniture(\s+set)?)\b/i;
function cosmeticNames(title) {
  if (!COSMETIC_RE.test(title || '')) return [];
  return String(title)
    .replace(/\b(new|outfits?|furniture\s+sets?|furniture|sets?|available|limited[- ]time|now)\b/gi, ' ')
    .replace(/[:!?.]+/g, ' ')
    .split(/\s*(?:&|,|\band\b)\s*/i)
    .map(words)
    .filter(n => n.trim().length >= 2);
}

export function applyAiEvents(items, { game, ver, events, url, by }) {
  let added = 0, filled = 0;
  for (const e of events) {
    const t = norm(e.title);
    const id = `${game}-cal-${ver || 'x'}-${slug(e.title)}`;
    // an empty English title must never match (an empty string is "inside" every string); community items keep their own dates
    const match = items.find(i => i.game === game && (i.kind === 'event' || (i.kind === 'endgame' && String(i.id).includes('-ann-'))) && !String(i.id).includes('-cal-') && !String(i.id).includes('-endgame-') && i.src !== 'community' && (() => {
      const te = norm(i.titleEn || ''), tv = norm(i.title);
      return (te.length >= 6 && (te.includes(t.slice(0, 12)) || t.includes(te.slice(0, 12)))) || (tv.length >= 6 && tv.includes(t.slice(0, 12)));
    })() && near(i.start, e.start, 4));
    // a battle pass or shop event: the picture lists paid-tier rewards, which are not free
    const paid = match?.paid || isPaidEvent(match?.titleEn || e.title) || isPaidEvent(match?.title);
    const reward = paid ? '' : rewardText(e.rewards);
    if (match) {
      const had = { reward: Boolean(match.reward), free: match.free !== undefined, rewardBy: Boolean(match.rewardBy), summary: Boolean(match.summary) };
      if (!match.summary && e.summary) match.summary = e.summary;
      const hasAmount = /\d/.test(match.reward || '') && PULL_CURRENCY_RE.test(match.reward || '');
      // a reward list already in Vietnamese (from gameta.gg) is better than the English words read from a picture
      if (reward && !hasAmount && !/[à-ỹ]/i.test(match.reward || '')) { match.reward = reward; match.free = e.rewards.some(r => PULL_CURRENCY_RE.test(r.name)) || match.free; match.rewardBy = by; filled++; }
      // a reward written by an earlier AI run that only named generic icons is cleared
      else if (match.rewardBy && !hasAmount && !reward) { delete match.reward; delete match.rewardBy; }
      const old = items.findIndex(i => i.id === id);
      if (old >= 0) {
        const cal = items.splice(old, 1)[0];
        // carry leftover calendar metadata only where the matched item and event both lack it
        if (!had.summary && !e.summary && cal.summary) match.summary = cal.summary;
        // free describes the reward, so it moves together with it
        if (!paid && !had.reward && !reward && cal.reward) { match.reward = cal.reward; match.free = cal.free || match.free; }
        else if (!paid && !had.free && !reward && cal.free !== undefined) match.free = cal.free;
        if (!had.rewardBy && !reward && cal.rewardBy) match.rewardBy = cal.rewardBy;
      }
      if (match.src !== 'official') { match.start = e.start; if (e.end) match.end = e.end; match.titleEn = e.title; match.src = 'official'; match.url = url; }
      continue;
    }
    const names = cosmeticNames(e.title);
    if (names.length && e.end && items.some(i => {
      if (i.game !== game || i.kind !== 'banner' || i.src !== 'official' || !i.titleEn || !i.end) return false;
      if (!near(i.start, e.start, 4) || !near(i.end, e.end, 4)) return false;
      const bt = words(i.titleEn);
      return names.every(n => bt.includes(n));
    })) {
      const old = items.findIndex(i => i.id === id);
      if (old >= 0) items.splice(old, 1);
      continue;
    }
    if (!e.end) continue;
    const item = { id, game, kind: 'event', title: e.title, titleEn: e.title, start: e.start, end: e.end, src: 'official', url, rewardBy: by, ...(e.summary ? { summary: e.summary } : {}) };
    if (!e.timed) item.approxStart = true;
    if (reward) { item.reward = reward; item.free = e.rewards.some(r => PULL_CURRENCY_RE.test(r.name)); }
    const old = items.findIndex(i => i.id === id);
    // replaced whole (keeps only the downloaded art), so an old reward never lingers
    if (old >= 0) items[old] = { ...item, img: items[old].img, imgSrc: items[old].imgSrc }; else { items.push(item); added++; }
  }
  return { added, filled };
}
