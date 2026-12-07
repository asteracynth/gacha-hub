// Schedules computed by code (plan §6): recurring endgame resets and livestream predictions.
// Only rules confirmed by a source are used. Genshin: Spiral Abyss resets on the 16th, Imaginarium
// Theater on the 1st, at 04:00 server time. ZZZ and WuWa endgame cycles have no dated anchor in any
// source we read, so they are not shown rather than guessed.
import { fromServer, isoVN, parseServer, http } from './lib/util.mjs';

const ENDGAME = {
  gi: [
    { key: 'abyss', title: 'La Hoàn Thâm Cảnh', titleEn: 'Spiral Abyss', day: 16, reward: 'Tối đa 800 Primogem', recur: 'Reset ngày 16 hằng tháng, 04:00 giờ server' },
    { key: 'theater', title: 'Nhà Hát Giả Tưởng', titleEn: 'Imaginarium Theater', day: 1, reward: 'Primogem theo số sao', recur: 'Reset ngày 1 hằng tháng, 04:00 giờ server' }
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
      out.push({ id: `${game}-endgame-${r.key}`, game, kind: 'endgame', title: r.title, titleEn: r.titleEn, start: isoVN(start), end: isoVN(end), reward: r.reward, recur: r.recur, every: Math.round((end - start) / 864e5), src: 'rule' });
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

// ZZZ: the wiki keeps one page per cycle ("Shiyu Defense/Critical Node/2026-11-27"); the version notice
// can move a cycle ("Phase I of Version 3.4's Deadly Assault will be updated on 2026/12/02 04:00").
const ZZZ_MODES = [
  { key: 'shiyu', prefix: 'Shiyu Defense/Critical Node/', title: 'Bảo Vệ Trụ Shiyu', titleEn: 'Shiyu Defense', reward: 'Tối đa 780 Polychrome', notice: /Shiyu Defense will be updated on (\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2})/i },
  { key: 'assault', prefix: 'Deadly Assault/', title: 'Tập Kích Nguy Cấp', titleEn: 'Deadly Assault', reward: 'Tối đa 300 Polychrome', notice: /Deadly Assault will be updated on (\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2})/i }
];
export async function zzzEndgame(noticeText = '', now = new Date()) {
  const out = [];
  for (const m of ZZZ_MODES) {
    const r = await http(`https://zenless-zone-zero.fandom.com/api.php?action=query&list=allpages&apprefix=${encodeURIComponent(m.prefix)}&aplimit=500&format=json`);
    const starts = (r.query?.allpages || []).map(p => (p.title.slice(m.prefix.length).match(/^(\d{4})-(\d{2})-(\d{2})$/) || [])).filter(x => x[1]).map(x => fromServer(x[1], x[2], x[3], 4, 0));
    const n = noticeText.match(m.notice);
    if (n) starts.push(parseServer(n[1]));
    starts.sort((a, b) => a - b);
    let cur = starts.filter(d => d <= now).pop();
    if (!cur) continue;
    // cycles last two weeks; roll forward from the latest known start if the wiki is behind
    while (+cur + 14 * 864e5 <= now) cur = new Date(+cur + 14 * 864e5);
    const next = starts.find(d => d > cur && d - cur < 20 * 864e5) || new Date(+cur + 14 * 864e5);
    out.push({ id: `zzz-endgame-${m.key}`, game: 'zzz', kind: 'endgame', title: m.title, titleEn: m.titleEn, start: isoVN(cur), end: isoVN(new Date(+next - 60e3)), reward: m.reward, recur: 'Đổi kỳ mỗi 2 tuần, 04:00 giờ server', every: 14, src: 'wiki', url: `https://zenless-zone-zero.fandom.com/wiki/${encodeURIComponent((m.prefix + isoVN(cur).slice(0, 10)).replace(/ /g, '_'))}` });
  }
  return out;
}
