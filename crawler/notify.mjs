// Web Push (plan §7): one summary notification per run, only for things not reported before.
// Subscriptions are saved by the app in data/push.json; the VAPID private key is the
// VAPID_PRIVATE_KEY secret. Nothing is sent without it.
// keys come from the repository: variable VAPID_PUBLIC_KEY and secret VAPID_PRIVATE_KEY
export const VAPID_PUBLIC = process.env.VAPID_PUBLIC_KEY || '';
const APP = 'https://asteracynth.github.io/gacha-hub/';

const day = 864e5;
const vn = d => { const v = new Date(+new Date(d) + 7 * 36e5); return `${String(v.getUTCDate()).padStart(2, '0')}/${String(v.getUTCMonth() + 1).padStart(2, '0')}`; };
const NAMES = { gi: 'Genshin', zzz: 'ZZZ', ww: 'WuWa', idv: 'Identity V', pp: 'Petit Planet', tft: 'TFT' };

// what is worth a notification right now; each line has a key so it is only sent once
export function collect({ feed, offline, prefs, health, now = new Date() }) {
  const out = [], starred = new Set(prefs.starred || []);
  for (const i of feed.items || []) {
    const s = new Date(i.start), e = new Date(i.end), g = NAMES[i.game] || i.game;
    if (i.kind === 'event' && i.free && s <= now && e > now && e - now < 2 * day) out.push({ key: `ev:${i.id}`, text: `${g}: "${i.title}" hết hạn ${vn(e)}${i.reward ? ' (' + i.reward + ')' : ''}` });
    if (i.kind === 'banner' && (i.featured || []).some(f => [...starred].some(n => n.toLowerCase().startsWith(f.toLowerCase()) || f.toLowerCase().startsWith(n.toLowerCase().split(' (')[0]))) && s > now - day && s - now < 3 * day)
      out.push({ key: `bn:${i.id}`, text: `${g}: banner ${(i.featured || []).join(' & ')} mở ${vn(s)}` });
  }
  for (const c of feed.codes || []) out.push({ key: `code:${c.game}:${c.code}`, text: `${NAMES[c.game] || c.game}: code mới ${c.code}${c.reward ? ' (' + c.reward + ')' : ''}`, quietFirst: true });
  for (const u of feed.upcoming || []) out.push({ key: `up:${u.id}:${u.status}:${u.date || ''}`, text: `${NAMES[u.game] || u.game}: ${u.name} ${u.status === 'official' ? 'đã công bố' : u.status === 'beta' ? 'có trong beta' : 'bị leak'}${u.date ? ', ra ' + vn(u.date) : ''}`, quietFirst: true });
  const wish = prefs.wishlist || [], prices = offline.prices || [];
  const sales = wish.map(w => ({ w, p: prices.find(x => (x.name || '').toLowerCase() === w.name.toLowerCase()) })).filter(x => x.p && x.p.discount > 0).sort((a, b) => b.p.discount - a.p.discount);
  const hit = sales.filter(x => x.p.discount >= (x.w.threshold ?? 30));
  if (hit.length) for (const x of hit) out.push({ key: `sale:${x.w.name}:${x.p.discount}`, text: `Steam: ${x.w.name} giảm ${x.p.discount}% còn ${x.p.price}` });
  else if (sales.length) out.push({ key: `sale:${sales[0].w.name}:${sales[0].p.discount}`, text: `Steam: ${sales[0].w.name} giảm ${sales[0].p.discount}%${sales.length > 1 ? ` và ${sales.length - 1} game khác` : ''}` });
  for (const n of offline.news || []) if (n.big) out.push({ key: `news:${n.id || n.title}`, text: `${n.game}: ${n.title}`, quietFirst: true });
  for (const [g, h] of Object.entries(health.games || {})) if (h.status === 'error') out.push({ key: `err:${g}:${String(h.lastRun || '').slice(0, 10)}`, text: `Không lấy được dữ liệu ${NAMES[g] || g}, đang giữ dữ liệu cũ` });
  return out;
}

export async function notify({ feed, offline, prefs, health, push, state, now = new Date() }) {
  state.notified = state.notified || {};
  const first = !state.notifyInit;
  const fresh = collect({ feed, offline, prefs, health, now }).filter(x => !state.notified[x.key]);
  const mark = list => { for (const x of list) state.notified[x.key] = now.toISOString(); };
  if (first) mark(fresh.filter(x => x.quietFirst));
  // forget keys older than 60 days
  for (const [k, t] of Object.entries(state.notified)) if (now - new Date(t) > 60 * day) delete state.notified[k];
  state.notifyInit = true;
  // on the first run, codes / characters / news already known are recorded, not announced
  const lines = fresh.filter(x => !(first && x.quietFirst)).map(x => x.text);
  const subs = Array.isArray(push?.subscriptions) ? push.subscriptions : [];
  if (!lines.length) { mark(fresh); return { sent: 0, lines: 0, subs: subs.length }; }
  // nothing is marked as reported until it has actually been sent
  if (!process.env.VAPID_PRIVATE_KEY || !VAPID_PUBLIC || !subs.length) return { sent: 0, lines: lines.length, subs: subs.length, note: !subs.length ? 'chưa có máy nào bật thông báo' : 'thiếu khoá VAPID' };
  const webpush = (await import('web-push')).default;
  webpush.setVapidDetails(APP, VAPID_PUBLIC, process.env.VAPID_PRIVATE_KEY);
  const body = lines.slice(0, 4).join('\n') + (lines.length > 4 ? `\n… và ${lines.length - 4} tin khác` : '');
  const payload = JSON.stringify({ title: `Gacha Radar: ${lines.length} tin mới`, body, url: APP + '#today' });
  let sent = 0; const keep = [];
  for (const s of subs) {
    try { await webpush.sendNotification(s, payload, { TTL: 12 * 3600 }); sent++; keep.push(s); }
    catch (e) { if (e.statusCode !== 404 && e.statusCode !== 410) keep.push(s); } // 404/410: the device unsubscribed
  }
  push.subscriptions = keep;
  if (sent) mark(fresh);
  return { sent, lines: lines.length, subs: keep.length };
}
