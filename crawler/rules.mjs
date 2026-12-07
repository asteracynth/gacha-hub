// Schedules computed by code (plan §6): recurring endgame resets and livestream predictions.
// Only rules confirmed by a source are used. Genshin: Spiral Abyss resets on the 16th, Imaginarium
// Theater on the 1st, at 04:00 server time. ZZZ and WuWa endgame cycles have no dated anchor in any
// source we read, so they are not shown rather than guessed.
import { fromServer, isoVN } from './lib/util.mjs';

const ENDGAME = {
  gi: [
    { key: 'abyss', title: 'Spiral Abyss', day: 16, reward: 'Tối đa 800 Primogem', recur: 'Reset ngày 16 hằng tháng, 04:00 giờ server' },
    { key: 'theater', title: 'Imaginarium Theater', day: 1, reward: 'Primogem theo số sao', recur: 'Reset ngày 1 hằng tháng, 04:00 giờ server' }
  ]
};
// livestream: days before the version and the usual hour (UTC+8)
const LIVE = { gi: { days: 12, h: 20 }, zzz: { days: 12, h: 19 }, ww: { days: 8, h: 19, m: 30 } };

export function endgameItems(now = new Date()) {
  const out = [];
  for (const [game, list] of Object.entries(ENDGAME)) {
    for (const r of list) {
      // the cycle that contains now: last reset <= now < next reset
      const v = new Date(+now + 8 * 36e5);
      let y = v.getUTCFullYear(), m = v.getUTCMonth() + 1;
      let start = fromServer(y, m, r.day, 4, 0);
      if (start > now) { m -= 1; if (!m) { m = 12; y -= 1; } start = fromServer(y, m, r.day, 4, 0); }
      let ny = y, nm = m + 1; if (nm > 12) { nm = 1; ny += 1; }
      const end = new Date(+fromServer(ny, nm, r.day, 4, 0) - 60e3);
      out.push({ id: `${game}-endgame-${r.key}`, game, kind: 'endgame', title: r.title, start: isoVN(start), end: isoVN(end), reward: r.reward, recur: r.recur, every: Math.round((end - start) / 864e5), src: 'rule' });
    }
  }
  return out;
}

// predicted livestream before every upcoming version that has no official one yet
export function livestreamItems(items, now = new Date()) {
  const out = [];
  for (const [game, rule] of Object.entries(LIVE)) {
    for (const p of items.filter(i => i.game === game && i.kind === 'patch' && new Date(i.start) > now)) {
      const v = (p.title.match(/\d+\.\d+/) || [])[0];
      if (!v || items.some(i => i.game === game && i.kind === 'livestream' && i.id.endsWith(`-${v}`) && i.src === 'official')) continue;
      const d = new Date(+new Date(p.start) - rule.days * 864e5), x = new Date(+d + 8 * 36e5);
      const s = fromServer(x.getUTCFullYear(), x.getUTCMonth() + 1, x.getUTCDate(), rule.h, rule.m || 0);
      if (s < now - 864e5) continue;
      out.push({ id: `${game}-live-${v}`, game, kind: 'livestream', title: `Livestream ${v}`, start: isoVN(s), end: isoVN(new Date(+s + 2 * 36e5)), predicted: true, src: 'rule', note: `Dự đoán: thường ${rule.days} ngày trước phiên bản` });
    }
  }
  return out;
}
