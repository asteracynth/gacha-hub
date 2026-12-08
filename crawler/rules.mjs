// Schedules computed by code (plan §6): recurring endgame resets and livestream predictions.
// Only rules confirmed by a source are used. Genshin: Spiral Abyss resets on the 16th, Imaginarium
// Theater on the 1st, at 04:00 server time. ZZZ and WuWa endgame cycles have no dated anchor in any
// source we read, so they are not shown rather than guessed.
import { fromServer, isoVN, parseServer, http, log } from './lib/util.mjs';

const ENDGAME = {
  gi: [
    { key: 'abyss', title: 'La Hoàn Thâm Cảnh', titleEn: 'Spiral Abyss', day: 16, reward: 'Tối đa 800 Primogem', recur: 'Reset ngày 16 hằng tháng, 04:00 giờ server' },
    { key: 'theater', title: 'Nhà Hát Giả Tưởng', titleEn: 'Imaginarium Theater', day: 1, reward: 'Primogem theo số sao', recur: 'Reset ngày 1 hằng tháng, 04:00 giờ server' }
  ]
};
// livestream: days before the version and the usual hour (UTC+8)
const LIVE = { gi: { days: 12, h: 20 }, zzz: { days: 12, h: 19 }, ww: { days: 8, h: 19, m: 30 }, hsr: { days: 12, h: 19, m: 30 } };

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

// Honkai: Star Rail: the wiki keeps one page per version for each endgame mode ("Pure Fiction/Stages/4.7") with
// time_start / time_end in server time (UTC+8). Official Vietnamese names come from the version notices.
// Memory of Chaos can span two seasons in one page; the window is shown as the wiki gives it.
const HSR_MODES = [
  { key: 'moc', prefix: 'Forgotten Hall/Stages/', title: 'Hồi Ức Hỗn Độn', titleEn: 'Memory of Chaos' },
  { key: 'pf', prefix: 'Pure Fiction/Stages/', title: 'Kể Chuyện Hư Cấu', titleEn: 'Pure Fiction' },
  { key: 'as', prefix: 'Apocalyptic Shadow/Stages/', title: 'Ảo Ảnh Tận Thế', titleEn: 'Apocalyptic Shadow' },
  { key: 'aa', prefix: 'Anomaly Arbitration/Stages/', title: 'Anomaly Arbitration', titleEn: 'Anomaly Arbitration' }
];
const HSR_EVERY = 42; // a season is about six weeks
export async function hsrEndgame(now = new Date()) {
  const out = [], WK = 'honkai-star-rail.fandom.com';
  for (const m of HSR_MODES) {
    try {
      const r = await http(`https://${WK}/api.php?action=query&list=allpages&apprefix=${encodeURIComponent(m.prefix)}&aplimit=500&format=json`);
      const vers = (r.query?.allpages || []).map(p => p.title.slice(m.prefix.length)).filter(v => /^\d+\.\d+$/.test(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true })).slice(-3);
      const wins = [];
      for (const v of vers) {
        const t = (await http(`https://${WK}/api.php?action=parse&page=${encodeURIComponent(m.prefix + v)}&prop=wikitext&format=json`)).parse?.wikitext?.['*'] || '';
        const a = parseServer((t.match(/time_start\s*=\s*(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2})/) || [])[1]), b = parseServer((t.match(/time_end\s*=\s*(\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}:\d{2})/) || [])[1]);
        if (a && b && a < b) wins.push({ s: a, e: b });
      }
      wins.sort((x, y) => x.s - y.s);
      let cur = wins.find(w => w.s <= now && now < w.e), src = 'wiki';
      if (!cur) cur = wins.find(w => w.s > now);
      if (!cur && wins.length) { // the wiki is behind: roll the last season forward
        let w = wins[wins.length - 1];
        while (w.e <= now) w = { s: w.e, e: new Date(+w.e + HSR_EVERY * 864e5) };
        cur = w; src = 'rule';
      }
      if (!cur) { log(`[hsr endgame] ${m.titleEn}: không có lịch trên wiki`); continue; }
      // the wiki writes a season end as 04:00:00 or 03:59:59: both mean the same moment
      const end = new Date(+cur.e - (cur.e.getUTCSeconds() === 59 ? 0 : 60e3));
      out.push({ id: `hsr-endgame-${m.key}`, game: 'hsr', kind: 'endgame', title: m.title, titleEn: m.titleEn, start: isoVN(cur.s), end: isoVN(end), recur: 'Đổi kỳ khoảng mỗi 6 tuần, lịch theo wiki cộng đồng', every: HSR_EVERY, src });
    } catch (e) { log(`LỖI  endgame HSR ${m.titleEn}`, e.message); }
  }
  return out;
}
