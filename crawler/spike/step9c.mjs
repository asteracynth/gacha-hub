// Step 9c: HSR Vietnamese names of endgame modes and warps; wiki endgame schedule fields
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
const tryDo = async (k, fn) => { try { await fn(); } catch (e) { w(`${k} LỖI ${e.message}`); } };
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l });
const base = 'https://sg-hkrpg-api.hoyoverse.com/common/hkrpg_global/announcement/api/';
const Q = lang => `game=hkrpg&game_biz=hkrpg_global&lang=${lang}&bundle_id=hkrpg_global&platform=pc&region=prod_official_asia&level=70&uid=800000000`;
const KW = /Hỗn Độn|Hư Cấu|Khải Huyền|Dị Thường|Phán Quyết|Bóng Ma|Ảo Ảnh|Kỷ Niệm|Nón Ánh Sáng|Bước Nhảy/i;
await tryDo('vi ann', async () => {
  const c = await http(`${base}getAnnContent?${Q('vi')}`);
  const all = [...(c.data.list || []), ...(c.data.pic_list || [])];
  const by = Object.fromEntries(all.map(x => [x.ann_id, x]));
  for (const id of [1406, 1457]) w(`\n### VI ${id} ${by[id]?.title}\n` + htmlToText(by[id]?.content).slice(0, 2600));
  w('\n## từ khóa trong thông báo vi');
  for (const a of all) for (const m of htmlToText(a.content).matchAll(/[^\n]{0,70}(Hỗn Độn|Hư Cấu|Khải Huyền|Dị Thường|Phán Quyết)[^\n]{0,90}/gi)) w(`${a.ann_id}: ${m[0]}`);
});
await tryDo('vi posts', async () => {
  w('\n## từ khóa trong bài HoYoLAB vi');
  const seen = new Set();
  for (const type of [1, 2, 3]) {
    const l = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=6&page_size=25&type=${type}`, { headers: H('vi-vn') })).data?.list || [];
    for (const x of l) { if (seen.has(x.post.post_id)) continue; seen.add(x.post.post_id); if (KW.test(x.post.subject)) w(`TIÊU ĐỀ ${x.post.post_id}: ${x.post.subject}`); }
    for (const x of l.slice(0, 18)) { try { const d = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=${x.post.post_id}`, { headers: H('vi-vn') })).data?.post?.post || {}; let t = htmlToText(d.content); if (t.length < 40 && d.structured_content) t = JSON.parse(d.structured_content).map(o => typeof o.insert === 'string' ? o.insert : '\n').join(''); for (const m of t.matchAll(/[^\n]{0,60}(Ký Ức Hỗn Độn|Hồi Ức Hỗn Độn|Hư Cấu Thuần Túy|Khải Huyền|Phán Quyết Dị Thường|Dị Thường)[^\n]{0,80}/gi)) w(`${x.post.post_id}: ${m[0]}`); } catch {} }
  }
});
const WK = 'honkai-star-rail.fandom.com';
for (const [mode, prefix] of [['MoC', 'Forgotten Hall/Stages/'], ['PF', 'Pure Fiction/Stages/'], ['AS', 'Apocalyptic Shadow/Stages/'], ['AA', 'Anomaly Arbitration/Stages/']]) await tryDo('wiki ' + mode, async () => {
  const r = await http(`https://${WK}/api.php?action=query&list=allpages&apprefix=${encodeURIComponent(prefix)}&aplimit=500&format=json`);
  const vers = (r.query?.allpages || []).map(p => p.title.slice(prefix.length)).filter(v => /^\d+\.\d+$/.test(v)).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  w(`\n## ${mode} versions: ${vers.join(' ')}`);
  for (const v of vers.slice(-3)) { const t = (await http(`https://${WK}/api.php?action=parse&page=${encodeURIComponent(prefix + v)}&prop=wikitext&format=json`)).parse?.wikitext?.['*'] || ''; const times = [...t.matchAll(/time_(start|end)\s*=\s*([^\n|]+)/g)].map(m => `${m[1]}=${m[2].trim()}`); w(`${prefix}${v}: ${times.length} mốc: ${times.slice(0, 12).join(' ; ')}`); }
});
await mkdir('reports/step9', { recursive: true });
await writeFile('reports/step9/hsr3.txt', s);
console.log(s.slice(0, 1500));
