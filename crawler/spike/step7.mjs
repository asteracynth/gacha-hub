// Step 7: banner pictures inside notices (ZZZ, WuWa), links in notices (web events), Genshin 7.3 art, TFT sets.
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
const tryDo = async (k, fn) => { try { await fn(); } catch (e) { w(`${k} LỖI ${e.message}`); } };
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l });
const imgs = html => [...String(html).replace(/&quot;/g, '"').replace(/&amp;/g, '&').matchAll(/<img[^>]+src=["']([^"']+)["']/gi)].map(m => m[1]);
const links = html => [...new Set([...String(html).replace(/&quot;/g, '"').replace(/&amp;/g, '&').matchAll(/href=["']([^"']+)["']|(https?:\/\/[^\s"'<>]+)/gi)].map(m => m[1] || m[2]).filter(u => !/\.(png|jpe?g|webp|gif)(\?|$)/i.test(u)))];
const ANN = {
  gi: ['https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/', 'game=hk4e&game_biz=hk4e_global&lang=vi&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000'],
  zzz: ['https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/', 'game=nap&game_biz=nap_global&lang=vi&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000']
};
for (const [g, [base, q]] of Object.entries(ANN)) await tryDo('ann ' + g, async () => {
  const c = await http(`${base}getAnnContent?${q}`);
  for (const a of [...(c.data?.list || []), ...(c.data?.pic_list || [])]) {
    w(`\n## ${g} ann ${a.ann_id} | ${a.title} | ${a.subtitle || ''}\n banner: ${a.banner || ''}`);
    for (const u of imgs(a.content)) w(` img: ${u}`);
    for (const u of links(a.content)) w(` link: ${u}`);
    const t = htmlToText(a.content); for (const m of t.matchAll(/[^\n]{0,100}(trang sự kiện|sự kiện web|truy cập|Nhấp vào|nhấn vào|đường dẫn)[^\n]{0,100}/gi)) w(` text: ${m[0]}`);
  }
});
// WuWa: Convene notices, every picture with the nearby text
await tryDo('kuro', async () => {
  const B = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
  const menu = await http(B + 'ArticleMenu.json'); const list = (Array.isArray(menu) ? menu : menu.data || []).sort((x, y) => String(y.createTime).localeCompare(String(x.createTime)));
  for (const a of list.filter(x => /Convene/i.test(x.articleTitle || '')).slice(0, 3)) {
    const d = await http(`${B}article/${a.articleId}.json`), html = String(d.articleContent || d.content || '');
    w(`\n## kuro ${a.articleId} | ${a.articleTitle} | cover ${a.suggestCover || ''}`);
    const parts = html.replace(/&quot;/g, '"').split(/(<img[^>]+>)/i);
    parts.forEach((p, k) => { const m = p.match(/<img[^>]+src=["']([^"']+)["']/i); if (m) w(` img: ${m[1]} | before: ${htmlToText(parts[k - 1] || '').slice(-90).replace(/\n/g, ' ')} | after: ${htmlToText(parts[k + 1] || '').slice(0, 90).replace(/\n/g, ' ')}`); });
  }
  for (const a of list.slice(0, 40)) w(`kuro list ${a.articleId} ${a.createTime} | ${a.articleTitle}`);
});
// Genshin HoYoLAB posts mentioning 7.3 with covers
for (const lang of ['en-us', 'vi-vn']) await tryDo('gi posts', async () => {
  for (const type of [1, 2, 3]) {
    const l = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=2&page_size=40&type=${type}`, { headers: H(lang) })).data?.list || [];
    for (const x of l) w(`gi ${lang} t${type} ${new Date(x.post.created_at * 1000).toISOString().slice(0, 10)} | ${x.post.subject} | ${x.cover_list?.[0]?.url || x.image_list?.[0]?.url || ''}`);
  }
});
// TFT sets: news list, and the League wiki set table
await tryDo('tft news', async () => {
  const h = await http('https://teamfighttactics.leagueoflegends.com/en-us/news/', { as: 'text' });
  const t = htmlToText(h).split('\n').map(x => x.trim()).filter(Boolean);
  t.forEach((x, k) => { if (/Set \d+|set \d+/i.test(x)) w(`tft news: ${t[k - 1] || ''} | ${x}`); });
  for (const m of h.matchAll(/https:\/\/cmsassets\.rgpub\.io\/[^"'\s\\]+?1920x1080\.jpg/g)) w(`tft art: ${m[0]}`);
  for (const m of h.matchAll(/"title":"([^"]+)"[^{}]{0,400}?"url":"([^"]+)"/g)) w(`tft item: ${m[1]} | ${m[2]}`);
});
await tryDo('tft wiki', async () => {
  const r = await http('https://wiki.leagueoflegends.com/en-us/api.php?action=parse&page=TFT:Set&prop=wikitext&format=json').catch(() => null)
    || await http('https://leagueoflegends.fandom.com/api.php?action=parse&page=Teamfight_Tactics&prop=wikitext&format=json');
  const t = r.parse?.wikitext?.['*'] || ''; const i = t.search(/Set 1[5-9]|Set 2\d/); w('tft wiki:\n' + t.slice(Math.max(0, i - 2500), i + 2500));
});
await mkdir('reports/step7', { recursive: true });
await writeFile('reports/step7/dump.txt', s);
console.log(s.slice(0, 3000));
