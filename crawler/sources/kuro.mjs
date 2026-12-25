// Wuthering Waves: official Kuro Games website JSON (English; Kuro has no Vietnamese site).
// - version: "Patch Notes for Version X" (maintenance start) and "Version Preview ... Scheduled for Release on …"
// - banners: "[Version X Featured Resonator/Weapon Convene: Phase N]" (plain text with exact times)
// - events: "[Name] <type> Event" sections of the newest Patch Notes (text, with a dated Duration);
//   "Upcoming Events in Wuthering Waves Version X" is one long picture, read by the AI step
import { http, htmlToText, findRange, isoVN, parseServer, fromServer, uniq, picturesWithText } from '../lib/util.mjs';
import { isNewsWorthy } from './news.mjs';

const BASE = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const LIVE_DELAY = 7 * 36e5; // a banner starts 7h after the maintenance start (= maintenance end), for notes and previews alike
const APPROX_DAYS = 42; // end of a version when no exact end is known yet
const page = id => `https://wutheringwaves.kurogame.com/en/main/news/detail/${id}`;
// "[Name] Leisure Event", "[Special Events] [Cubie Wars] Leisure Event", "[X] Featured Exploration Event: Place", "[X] Web Event"
const EV_HEAD = /^(?:\[[^\]]*\]\s*)?\[([^\]]+)\]\s+(.+?)\s+Event(?::.*)?$/;
// the text of the article as lines → [{ name, type, desc, duration }]; a section ends at the next heading or header ("✦New Merch✦")
export function eventSections(text) {
  const out = [];
  let cur = null;
  for (const line of String(text || '').split('\n').map(l => l.trim())) {
    const h = line.match(EV_HEAD);
    if (h) { cur = { name: h[1].trim(), type: h[2].trim(), desc: [], duration: null }; out.push(cur); continue; }
    if (!cur || /^\[/.test(line) || /^✦.*✦$/.test(line) || /^●/.test(line)) { cur = null; continue; }
    const d = line.match(/^✦Duration✦?:?\s*(.+)$/i);
    if (d) { cur.duration = d[1].trim(); cur = null; continue; } // the Duration closes the section
    if (line) cur.desc.push(line);
  }
  return out.map(s => ({ ...s, desc: s.desc.join(' ') }));
}
const slugOf = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const imagesOf = html => [...new Set([...html.replace(/&quot;/g, '"').replace(/&amp;/g, '&').matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]).filter(u => /^https:/.test(u)))];

export async function crawlKuro({ fetchJson = http, now = Date.now() } = {}) {
  const menu = await fetchJson(BASE + 'ArticleMenu.json');
  const list = (Array.isArray(menu) ? menu : menu.data || []).sort((x, y) => String(y.createTime).localeCompare(String(x.createTime)));
  const items = [], pages = [], fetched = new Map(), skipped = [], evSkipped = [];
  const article = async a => {
    if (fetched.has(a.articleId)) return fetched.get(a.articleId);
    const d = await fetchJson(`${BASE}article/${a.articleId}.json`);
    const res = { html: String(d.articleContent || d.content || ''), text: htmlToText(d.articleContent || d.content || '') };
    fetched.set(a.articleId, res);
    return res;
  };

  // ---- versions ----
  const ver = t => (t.match(/Version (\d+\.\d+)/i) || [])[1];
  const cmpVer = (a, b) => { const [x, y] = [a, b].map(t => t.split('.').map(Number)); return x[0] - y[0] || x[1] - y[1]; }; // 4.10 > 4.9
  const noteVer = a => (String(a.articleTitle || '').match(/Patch Notes for (?:Wuthering Waves )?Version (\d+\.\d+)/i) || [])[1];
  const previews = list.filter(a => /Version Preview \| Version \d+\.\d+/i.test(a.articleTitle || ''));
  const releaseOf = a => { // 'Scheduled for Release on November 12th (UTC+8)': year from the article date; 04:00 = maintenance start
    const m = a.articleTitle.match(/Release on (\w+) (\d{1,2})/i);
    if (!m || !MONTHS[m[1].toLowerCase()]) return null;
    const y = +String(a.createTime).slice(0, 4), mo = MONTHS[m[1].toLowerCase()];
    return fromServer(mo < +String(a.createTime).slice(5, 7) ? y + 1 : y, mo, m[2], 4, 0);
  };
  const maintStartOf = async a => { // "✦Maintenance Time: 2026-12-22 04:00 - …" in the notes; null when the article has none
    const { text } = await article(a);
    const m = text.match(/Maintenance Time:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/);
    return m ? parseServer(m[1]) : null;
  };
  const nameOf = t => (t.match(/Version \d+\.\d+[^"“]*["“]([^"”]+)["”]/) || t.match(/Version \d+\.\d+: (.+)$/) || [])[1];
  // when version v went live (maintenance start): from its own notes, or its preview title
  const verStart = async v => {
    const n = list.find(a => noteVer(a) === v);
    const fromNotes = n && await maintStartOf(n);
    if (fromNotes) return fromNotes;
    const p = previews.find(x => ver(x.articleTitle) === v);
    return p ? releaseOf(p) : null;
  };

  const notes = list.find(a => noteVer(a));
  if (notes) {
    const { text, html: notesHtml } = await article(notes);
    const v = noteVer(notes);
    const start = (await verStart(v)) || parseServer(notes.createTime); // article time: good enough for the patch, never for banners
    const endTxt = text.match(/conclusion of Version [\d.]+[\s\S]{0,300}?ends at:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/i);
    const next = previews.filter(p => cmpVer(ver(p.articleTitle), v) > 0).sort((x, y) => cmpVer(ver(x.articleTitle), ver(y.articleTitle)))[0]; // nearest later version
    const exact = endTxt ? new Date(+parseServer(endTxt[1]) + 60e3) : null;
    const nextRelease = next && releaseOf(next);
    const end = exact || nextRelease || new Date(+start + APPROX_DAYS * 864e5);
    const approx = !exact && !nextRelease;
    items.push({ id: `ww-v${v}`, game: 'ww', kind: 'patch', title: `Phiên bản ${v}${nameOf(notes.articleTitle) ? ` "${nameOf(notes.articleTitle)}"` : ''}`, start: isoVN(start), end: isoVN(end), src: 'official', url: page(notes.articleId), img: notes.suggestCover || imagesOf(notesHtml)[0] || '', ...(approx ? { approxEnd: true } : {}) });
    if (next && nextRelease && nextRelease > now) { // the next version's preview, as before: starts at its release
      items.push({ id: `ww-v${ver(next.articleTitle)}`, game: 'ww', kind: 'patch', title: `Phiên bản ${ver(next.articleTitle)}${nameOf(next.articleTitle) ? ` "${nameOf(next.articleTitle)}"` : ''}`, start: isoVN(nextRelease), end: isoVN(new Date(+nextRelease + APPROX_DAYS * 864e5)), src: 'official', url: page(next.articleId), img: next.suggestCover || '', approxEnd: true });
    }
  }
  // ---- events: "[Name] <type> Event" sections with a dated Duration; permanent ones are skipped silently ----
  // The two newest Patch Notes: the next version's notes come out before the update, while this version's events still run.
  for (const a of list.filter(noteVer).slice(0, 2)) {
    const { text } = await article(a);
    const miss = s => { if (a === notes) evSkipped.push(s.name); };
    for (const s of eventSections(text)) {
      if (!s.duration) { miss(s); continue; }
      if (/Permanently/i.test(s.duration)) continue;
      const r = findRange(s.duration);
      if (!r || !r.end) { console.log(`[ww event] không đọc được thời gian: ${s.name} (${s.duration})`); miss(s); continue; }
      if (r.end < now - 2 * 864e5) continue; // already ended: not a problem
      let start = r.start;
      if (!start && r.afterVersion) { const vs = await verStart(r.afterVersion); if (vs) start = new Date(+vs + LIVE_DELAY); }
      if (!start) { console.log(`[ww event] không xác định được ngày bắt đầu: ${s.name} (${s.duration})`); miss(s); continue; }
      let id = `ww-ann-${a.articleId}-ev-${slugOf(s.name) || isoVN(r.end).slice(0, 10)}`;
      if (items.some(x => x.id === id)) id += `-${isoVN(start).slice(0, 10)}`; // a second round of the same event
      if (items.some(x => x.id === id)) continue;
      items.push({ id, game: 'ww', kind: 'event', title: s.name, titleEn: s.name, start: isoVN(start), end: isoVN(r.end), src: 'official', url: page(a.articleId), _text: [`${s.type} event.`, s.desc, `Duration: ${s.duration}`].filter(Boolean).join(' ') });
    }
  }
  // ---- banners: the two latest Convene notices ----
  for (const a of list.filter(x => /Featured Resonator\/Weapon Convene: Phase/i.test(x.articleTitle || '')).slice(0, 2)) {
    const { text, html } = await article(a);
    // each banner picture closes its own '[Name] Featured … Convene' section
    const pics = picturesWithText(html), picOf = n => (pics.find(p => p.before.includes(`[${n}]`)) || {}).src;
    // one section per "During the event, 5-Star …" line; a section header can be an image, so the
    // banner name comes from "[Name] is a Featured Resonator Convene event banner"
    for (const seg of text.split(/(?=During the event, 5-Star (?:Resonator|Weapon):)/).slice(1)) {
      const kind = /^During the event, 5-Star Resonator/.test(seg) ? 'Resonator' : 'Weapon';
      const five = (seg.match(/5-Star (?:Resonator|Weapon):\s*(.+?)(?:,\s*4-Star|\s+receive)/) || [])[1]?.trim();
      const four = (seg.match(/4-Star (?:Resonators|Weapons):\s*(.+?)\s+receive/) || [])[1];
      const fourStar = four ? uniq(four.split(/,\s*|\s+and\s+/).map(x => x.replace(/^and\s+/, '').trim())) : [];
      const name = kind === 'Resonator' ? ((seg.match(/\[([^\]]+)\] is a Featured Resonator Convene/) || [])[1] || five) : five;
      const r = findRange(seg);
      if (!five || !r || !r.end) { console.log(`[ww banner] không đọc được một đoạn: ${seg.slice(0, 160)}`); skipped.push(five || `[${a.articleId}] không rõ tên`); continue; }
      if (r.end < now - 2 * 864e5) continue; // already ended: not a problem
      let start = r.start;
      if (!start && r.afterVersion) { const vs = await verStart(r.afterVersion); if (vs) start = new Date(+vs + LIVE_DELAY); }
      if (!start) { console.log(`[ww banner] không xác định được ngày bắt đầu: ${five} (sau bản ${r.afterVersion || '?'})`); skipped.push(five); continue; }
      const id = `ww-ann-${a.articleId}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      items.push(kind === 'Resonator'
        ? { id, game: 'ww', kind: 'banner', bannerType: 'character', title: name, featured: [five], fourStar, start: isoVN(start), end: isoVN(r.end), src: 'official', url: page(a.articleId), img: picOf(name) || '' }
        : { id, game: 'ww', kind: 'banner', bannerType: 'weapon', title: name, featured: [], weapon: five, fourStar, start: isoVN(start), end: isoVN(r.end), src: 'official', url: page(a.articleId), img: picOf(name) || '' });
    }
  }
  const warn = [
    skipped.length ? `${skipped.length} banner Kuro không đọc được hoặc không rõ ngày bắt đầu, bỏ qua: ${skipped.join(', ')}` : '',
    evSkipped.length ? `${evSkipped.length} sự kiện Kuro không đọc được ngày, bỏ qua: ${evSkipped.join(', ')}` : '',
  ].filter(Boolean).join('; ');

  // ---- event page of the newest version, for the AI step ----
  for (const a of list.filter(x => /Upcoming Events in Wuthering Waves Version/i.test(x.articleTitle || '')).slice(0, 1)) {
    const { html } = await article(a);
    pages.push({ id: a.articleId, title: a.articleTitle, ver: ver(a.articleTitle), images: imagesOf(html), created: parseServer(a.createTime), url: page(a.articleId) });
  }

  // ---- recent articles for the news feed (reuses already-fetched bodies; at most a few extra CDN JSON reads) ----
  const articles = [];
  let extra = 0;
  for (const a of list.slice(0, 35)) {
    const created = parseServer(a.createTime);
    if (!created || now - +created > 35 * 864e5) continue;
    const title = String(a.articleTitle || '').trim();
    if (!title) continue;
    let body = fetched.get(a.articleId) || null;
    const desc = htmlToText(a.articleDesc || '');
    if (!body && !desc && extra < 6 && isNewsWorthy(title)) {
      extra++;
      body = await article(a).catch(() => null);
    }
    const img = a.suggestCover || (body ? imagesOf(body.html)[0] : '') || '';
    articles.push({ id: `ww-kuro-${a.articleId}`, game: 'ww', title, text: body?.text || desc, img, url: page(a.articleId), date: created.toISOString(), source: 'Kuro Games' });
  }
  return { items, pages, articles, warn, readIds: [...fetched.keys()].map(id => `ww-ann-${id}`), note: `${list.length} bài, ${items.filter(i => i.kind === 'banner').length} banner, ${items.filter(i => i.kind === 'event').length} sự kiện, ${pages.length} trang event` };
}
