// Wuthering Waves: official Kuro Games website JSON. The "Upcoming Events in Wuthering Waves Version X"
// article is one long picture with every event, its dates (server time) and rewards.
import { http } from '../lib/util.mjs';

const BASE = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
const VI = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/vi/';

export async function crawlKuro() {
  const menu = await http(BASE + 'ArticleMenu.json');
  const list = Array.isArray(menu) ? menu : menu.data || [];
  const pages = [];
  for (const a of list.filter(x => /Upcoming Events in Wuthering Waves Version/i.test(x.articleTitle || '')).sort((x, y) => String(y.createTime).localeCompare(String(x.createTime))).slice(0, 1)) {
    const d = await http(`${BASE}article/${a.articleId}.json`);
    const html = String(d.articleContent || d.content || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
    const images = [...new Set([...html.matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]).filter(u => /^https:/.test(u)))];
    pages.push({ id: a.articleId, title: a.articleTitle, ver: (a.articleTitle.match(/\d+\.\d+/) || [])[0], images, created: a.createTime, url: `https://wutheringwaves.kurogame.com/en/main/news/detail/${a.articleId}` });
  }
  // Vietnamese site, when it exists, only for names later
  let vi = null;
  try { vi = await http(VI + 'ArticleMenu.json'); } catch {}
  return { pages, hasVi: !!vi, note: `${list.length} bài, ${pages.length} bài lịch event` };
}
