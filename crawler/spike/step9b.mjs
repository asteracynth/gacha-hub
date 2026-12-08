// Step 9b: HSR full texts: warp notice, new stages, events; endgame wiki pages; special program post
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
const tryDo = async (k, fn) => { try { await fn(); } catch (e) { w(`${k} LỖI ${e.message}`); } };
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l });
const base = 'https://sg-hkrpg-api.hoyoverse.com/common/hkrpg_global/announcement/api/';
const Q = lang => `game=hkrpg&game_biz=hkrpg_global&lang=${lang}&bundle_id=hkrpg_global&platform=pc&region=prod_official_asia&level=70&uid=800000000`;
await tryDo('ann', async () => {
  const c = await http(`${base}getAnnContent?${Q('en')}`);
  const by = Object.fromEntries([...(c.data.list || []), ...(c.data.pic_list || [])].map(x => [x.ann_id, x]));
  for (const id of [1406, 1450, 1402, 1414, 1428, 1451]) w(`\n### ${id} ${by[id]?.title || ''}\n` + htmlToText(by[id]?.content).slice(0, 3800));
});
const post = async id => { const d = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=${id}`, { headers: H('en-us') })).data?.post?.post || {}; let t = htmlToText(d.content); if (t.length < 40 && d.structured_content) t = JSON.parse(d.structured_content).map(o => typeof o.insert === 'string' ? o.insert : (o.insert?.image ? '[IMG]' : '\n')).join(''); return `${d.subject}\n${t}`; };
for (const id of [47385253, 47210911, 47252183]) await tryDo('post ' + id, async () => w(`\n### POST ${id}\n` + (await post(id)).slice(0, 2600)));
const WK = 'honkai-star-rail.fandom.com';
for (const p of ['Forgotten_Hall/Stages/4.7', 'Pure_Fiction/Stages/4.7', 'Apocalyptic_Shadow/Stages/4.6', 'Anomaly_Arbitration/Stages/4.7', 'Forgotten_Hall', 'Anomaly_Arbitration']) await tryDo('wiki ' + p, async () => { const r = await http(`https://${WK}/api.php?action=parse&page=${p}&prop=wikitext&format=json`); w(`\n### WIKI ${p}\n` + (r.parse?.wikitext?.['*'] || '').slice(0, 1500)); });
await mkdir('reports/step9', { recursive: true });
await writeFile('reports/step9/hsr2.txt', s);
console.log(s.slice(0, 1500));
