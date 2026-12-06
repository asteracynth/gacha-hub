// Step 3 eval, part 1: saves the text of a fixed set of real articles to reports/eval/articles/.
// The gold answers are written by hand from these files (reports/eval/gold.json).
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';

const OUT = new URL('../../reports/eval/articles/', import.meta.url);
await mkdir(OUT, { recursive: true });
const ANN = {
  gi: 'https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/getAnnContent?game=hk4e&game_biz=hk4e_global&lang=en&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000',
  zzz: 'https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/getAnnContent?game=nap&game_biz=nap_global&lang=en&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000'
};
const H = { Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': 'en-us' };
const picked = [];
// text plus every picture of the article (rewards and calendars are published as images)
const imgsOf = html => [...String(html || '').replace(/&quot;/g, '"').replace(/&amp;/g, '&').matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]).filter(u => /^https:/.test(u));
const save = async (id, source, title, text, images = []) => {
  const files = [];
  for (const [k, u] of images.slice(0, 6).entries()) {
    try { const { buf, type } = await http(u, { as: 'buf' }); const ext = /png/.test(type) ? 'png' : /webp/.test(type) ? 'webp' : 'jpg'; const f = `${id}-${k + 1}.${ext}`; await writeFile(new URL(f, OUT), buf); files.push(f); } catch (e) { console.log('ảnh lỗi', u, e.message); }
  }
  await writeFile(new URL(`${id}.txt`, OUT), `# ${title}\n# nguồn: ${source}\n# ảnh: ${files.join(', ') || 'không có'}\n\n${text}\n`);
  picked.push({ id, source, title, chars: text.length, images: files });
};

// in-game notices: a banner, events whose rewards sit in tables, a ZZZ event
for (const [game, wants] of [['gi', [/^Event Wish "Harmonious/i, /Stygian Onslaught/i, /Frames of Fierce Splendor/i]], ['zzz', [/Special Visitor/i, /Lost in a Theatrical Dream/i]]]) {
  const c = await http(ANN[game]);
  const all = [...(c.data?.list || []), ...(c.data?.pic_list || [])];
  for (const re of wants) {
    const a = all.find(x => re.test(htmlToText(x.title || x.subtitle || '')));
    if (a) await save(`${game}-ann-${a.ann_id}`, 'thông báo trong game', htmlToText(a.title || a.subtitle), htmlToText(a.content), imgsOf(a.content));
    else console.log('không thấy', game, re);
  }
}
// HoYoLAB: the next version's event calendar (future events), a Petit Planet event, the latest code post
async function post(gid, re, prefix) {
  for (const type of [3, 1, 2]) {
    const l = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=${gid}&page_size=20&type=${type}`, { headers: H })).data?.list || [];
    const x = l.find(p => re.test(p.post.subject));
    if (!x) continue;
    const full = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=${x.post.post_id}`, { headers: H })).data?.post || {};
    const p = full.post || {};
    const pics = [...imgsOf(p.content), ...(full.image_list || []).map(i => i.url)];
    let t = htmlToText(p.content);
    if (t.length < 40 && p.structured_content) t = JSON.parse(p.structured_content).map(o => typeof o.insert === 'string' ? o.insert : '\n').join('');
    return save(`${prefix}-post-${x.post.post_id}`, 'HoYoLAB', x.post.subject, t, [...new Set(pics)]);
  }
  console.log('không thấy bài', re);
}
await post(2, /Version \d\.\d Event Calendar|Events Overview/i, 'gi');
await post(10, /Letter to Planet Tenders|Event Details/i, 'pp');
// WuWa: official Kuro article about the current Convene or upcoming events
const base = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
const menu = await http(base + 'ArticleMenu.json');
const list = Array.isArray(menu) ? menu : menu.data || [];
for (const re of [/Upcoming Events in Wuthering Waves Version/i]) {
  const a = list.find(x => re.test(x.articleTitle || ''));
  if (!a) { console.log('không thấy', re); continue; }
  const d = await http(`${base}article/${a.articleId}.json`);
  await save(`ww-article-${a.articleId}`, 'Kuro Games', a.articleTitle, htmlToText(d.articleContent || d.content || ''), imgsOf(d.articleContent || d.content));
}
await writeFile(new URL('../index.json', OUT), JSON.stringify(picked, null, 1));
console.log(picked.map(p => `${p.id} (${p.chars} ký tự) ${p.title}`).join('\n'));
