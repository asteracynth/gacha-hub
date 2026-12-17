// Wuthering Waves: official Kuro Games website JSON (English; Kuro has no Vietnamese site).
// - version: "Patch Notes for Version X" (maintenance start) and "Version Preview ... Scheduled for Release on …"
// - banners: "[Version X Featured Resonator/Weapon Convene: Phase N]" (plain text with exact times)
// - events: "Upcoming Events in Wuthering Waves Version X" is one long picture, read by the AI step
import { http, htmlToText, findRange, isoVN, parseServer, fromServer, uniq, picturesWithText } from '../lib/util.mjs';
import { isNewsWorthy } from './news.mjs';

const BASE = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
const MONTHS = { january: 1, february: 2, march: 3, april: 4, may: 5, june: 6, july: 7, august: 8, september: 9, october: 10, november: 11, december: 12 };
const page = id => `https://wutheringwaves.kurogame.com/en/main/news/detail/${id}`;
const imagesOf = html => [...new Set([...html.replace(/&quot;/g, '"').replace(/&amp;/g, '&').matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]).filter(u => /^https:/.test(u)))];

export async function crawlKuro() {
  const menu = await http(BASE + 'ArticleMenu.json');
  const list = (Array.isArray(menu) ? menu : menu.data || []).sort((x, y) => String(y.createTime).localeCompare(String(x.createTime)));
  const items = [], pages = [], now = Date.now(), fetched = new Map();
  const article = async a => {
    if (fetched.has(a.articleId)) return fetched.get(a.articleId);
    const d = await http(`${BASE}article/${a.articleId}.json`);
    const res = { html: String(d.articleContent || d.content || ''), text: htmlToText(d.articleContent || d.content || '') };
    fetched.set(a.articleId, res);
    return res;
  };

  // ---- versions ----
  const ver = t => (t.match(/Version (\d+\.\d+)/i) || [])[1];
  const previews = list.filter(a => /Version Preview \| Version \d+\.\d+/i.test(a.articleTitle || ''));
  const releaseOf = a => { // 'Scheduled for Release on November 12th (UTC+8)': year from the article date
    const m = a.articleTitle.match(/Release on (\w+) (\d{1,2})/i);
    if (!m || !MONTHS[m[1].toLowerCase()]) return null;
    const y = +String(a.createTime).slice(0, 4), mo = MONTHS[m[1].toLowerCase()];
    return fromServer(mo < +String(a.createTime).slice(5, 7) ? y + 1 : y, mo, m[2], 4, 0);
  };
  const nameOf = t => (t.match(/Version \d+\.\d+[^"“]*["“]([^"”]+)["”]/) || t.match(/Version \d+\.\d+: (.+)$/) || [])[1];
  const notes = list.find(a => /Patch Notes for (Wuthering Waves )?Version \d+\.\d+/i.test(a.articleTitle || ''));
  let current = null;
  if (notes) {
    const { text, html: notesHtml } = await article(notes);
    const v = ver(notes.articleTitle);
    const maint = text.match(/Maintenance Time:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/);
    const endTxt = text.match(/conclusion of Version [\d.]+[\s\S]{0,300}?ends at:\s*(\d{4}-\d{2}-\d{2} \d{2}:\d{2})/i);
    const start = maint ? parseServer(maint[1]) : parseServer(notes.createTime);
    const next = previews.find(p => +ver(p.articleTitle) > +v);
    const end = endTxt ? new Date(+parseServer(endTxt[1]) + 60e3) : next && releaseOf(next) ? releaseOf(next) : null;
    if (start && end) {
      current = { v, start, end };
      items.push({ id: `ww-v${v}`, game: 'ww', kind: 'patch', title: `Phiên bản ${v}${nameOf(notes.articleTitle) ? ` "${nameOf(notes.articleTitle)}"` : ''}`, start: isoVN(start), end: isoVN(end), src: 'official', url: page(notes.articleId), img: notes.suggestCover || imagesOf(notesHtml)[0] || '' });
    }
    if (next && releaseOf(next) && releaseOf(next) > now) {
      const s = releaseOf(next);
      items.push({ id: `ww-v${ver(next.articleTitle)}`, game: 'ww', kind: 'patch', title: `Phiên bản ${ver(next.articleTitle)}${nameOf(next.articleTitle) ? ` "${nameOf(next.articleTitle)}"` : ''}`, start: isoVN(s), end: isoVN(new Date(+s + 42 * 864e5)), src: 'official', url: page(next.articleId), img: next.suggestCover || '', approxEnd: true });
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
      if (!five || !r || !r.end) { console.log(`[ww banner] bỏ qua một đoạn: ${seg.slice(0, 160)}`); continue; }
      const start = r.start || (r.afterVersion && current && r.afterVersion === current.v ? new Date(+current.start + 7 * 36e5) : null);
      if (!start || r.end < now - 2 * 864e5) continue;
      const id = `ww-ann-${a.articleId}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`;
      items.push(kind === 'Resonator'
        ? { id, game: 'ww', kind: 'banner', bannerType: 'character', title: name, featured: [five], fourStar, start: isoVN(start), end: isoVN(r.end), src: 'official', url: page(a.articleId), img: picOf(name) || '' }
        : { id, game: 'ww', kind: 'banner', bannerType: 'weapon', title: name, featured: [], weapon: five, fourStar, start: isoVN(start), end: isoVN(r.end), src: 'official', url: page(a.articleId), img: picOf(name) || '' });
    }
  }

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
  return { items, pages, articles, note: `${list.length} bài, ${items.filter(i => i.kind === 'banner').length} banner, ${pages.length} trang event` };
}
