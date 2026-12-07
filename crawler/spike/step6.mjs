// Step 6: ZZZ endgame dates and Vietnamese names, game icons, version art for WuWa / Petit Planet / IDV / TFT.
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
const tryDo = async (k, fn) => { try { await fn(); } catch (e) { w(`${k} LỖI ${e.message}`); } };
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l });
// ZZZ: HoYoLAB posts about Shiyu / Deadly Assault (en + vi)
for (const [lang, re] of [['en-us', /Shiyu|Deadly Assault|Critical Node|Battle/i], ['vi-vn', /Shiyu|Tập Kích|Phòng|Thử Thách|Nguy Hiểm/i]]) await tryDo('zzz-posts', async () => {
  for (const type of [1, 2, 3]) {
    const l = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=8&page_size=40&type=${type}`, { headers: H(lang) })).data?.list || [];
    for (const x of l.filter(x => re.test(x.post.subject)).slice(0, 6)) w(`zzz ${lang} t${type} ${new Date(x.post.created_at * 1000).toISOString().slice(0, 16)} | ${x.post.subject}`);
  }
});
// ZZZ / GI Vietnamese notices mentioning endgame modes
for (const [g, base, q] of [['zzz', 'https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/', 'game=nap&game_biz=nap_global&lang=vi&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000'], ['gi', 'https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/', 'game=hk4e&game_biz=hk4e_global&lang=vi&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000']]) await tryDo('vi-ann', async () => {
  const c = await http(`${base}getAnnContent?${q}`);
  for (const a of [...(c.data?.list || []), ...(c.data?.pic_list || [])]) {
    const t = htmlToText(a.content);
    for (const m of t.matchAll(/[^\n]{0,80}(Shiyu|Tập Kích|La Hoàn|Nhà Hát|Ảo Cảnh|Thâm Cảnh|Kịch|Phòng Tuyến|Hiểm Ác)[^\n]{0,120}/g)) w(`${g} vi ann ${a.ann_id}: ${m[0]}`);
  }
});
// ZZZ wiki subpages
for (const pre of ['Shiyu Defense/', 'Deadly Assault/']) await tryDo('wiki', async () => {
  const r = await http(`https://zenless-zone-zero.fandom.com/api.php?action=query&list=prefixsearch&pssearch=${encodeURIComponent(pre)}&pslimit=30&format=json`);
  w(`zzz wiki ${pre}: ${(r.query?.prefixsearch || []).map(x => x.title).join(' | ')}`);
});
await tryDo('wiki-da', async () => { const r = await http('https://zenless-zone-zero.fandom.com/api.php?action=parse&page=Deadly_Assault&prop=wikitext&format=json'); const t = r.parse?.wikitext?.['*'] || ''; const i = t.indexOf('Current Rotation'); w('Deadly Assault current rotation:\n' + t.slice(i, i + 1500)); });
await tryDo('wiki-sd', async () => { const r = await http('https://zenless-zone-zero.fandom.com/api.php?action=parse&page=Shiyu_Defense/Critical_Node&prop=wikitext&format=json'); const t = r.parse?.wikitext?.['*'] || ''; w('Shiyu critical node (cuối trang):\n' + t.slice(-2000)); });
// game icons from Google Play
for (const [g, id] of [['gi', 'com.miHoYo.GenshinImpact'], ['zzz', 'com.HoYoverse.Nap'], ['ww', 'com.kurogame.wutheringwaves.global'], ['idv', 'com.netease.idv.googleplay'], ['tft', 'com.riotgames.league.teamfighttactics'], ['pp', 'com.HoYoverse.PetitPlanet']]) await tryDo('icon', async () => {
  const h = await http(`https://play.google.com/store/apps/details?id=${id}&hl=en`, { as: 'text' });
  const og = (h.match(/<meta property="og:image" content="([^"]+)"/) || [])[1];
  const title = (h.match(/<title[^>]*>([^<]+)/) || [])[1];
  w(`icon ${g} ${id}: ${title} | ${og}`);
});
await tryDo('icon-pp', async () => { const h = await http('https://play.google.com/store/search?q=petit%20planet%20hoyoverse&c=apps&hl=en', { as: 'text' }); w('pp search: ' + [...new Set([...h.matchAll(/details\?id=([\w.]+)/g)].map(m => m[1]))].slice(0, 6).join(', ')); });
// version art candidates
await tryDo('ww-art', async () => {
  const K = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
  const list = await http(K + 'ArticleMenu.json');
  for (const a of list.filter(x => /Patch Notes|Version Preview|Update Content/i.test(x.articleTitle)).slice(0, 3)) w(`ww ${a.articleTitle} | cover ${a.suggestCover} | `);
});
await tryDo('pp-art', async () => { const l = (await http('https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=10&page_size=30&type=3', { headers: H('vi-vn') })).data?.list || []; for (const x of l.slice(0, 12)) w(`pp vi ${x.post.subject} | ${x.cover_list?.[0]?.url || ''}`); });
await tryDo('idv-art', async () => { const r = await http('https://id5.fandom.com/api.php?action=query&titles=Season%2045&prop=pageimages|images&piprop=original&imlimit=40&format=json'); const p = Object.values(r.query.pages)[0]; w('idv season art: ' + JSON.stringify(p.original) + ' | ' + (p.images || []).map(i => i.title).slice(0, 25).join(', ')); });
await tryDo('tft-art', async () => { const h = await http('https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/', { as: 'text' }); const imgs = [...new Set([...h.matchAll(/https:\/\/cmsassets\.rgpub\.io\/[^"'\s\\]+?\.(?:jpg|png)/g)].map(m => m[0]))].slice(0, 6); w('tft imgs: ' + imgs.join('\n')); });
await mkdir(new URL('../../reports/step6/', import.meta.url), { recursive: true });
await writeFile(new URL('../../reports/step6/dump.txt', import.meta.url), s);
console.log(s.length);
