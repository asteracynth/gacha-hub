// Step 9: Honkai: Star Rail sources. Announcement API (en + vi), HoYoLAB posts, wiki, codes, icon.
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText, picturesWithText } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
const tryDo = async (k, fn) => { try { await fn(); } catch (e) { w(`${k} LỖI ${e.message}`); } };
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l, 'x-rpc-show-translated': 'false' });
const BASES = [
  'https://hkrpg-api.hoyoverse.com/common/hkrpg_global/announcement/api/',
  'https://sg-hkrpg-api.hoyoverse.com/common/hkrpg_global/announcement/api/',
  'https://sg-public-api.hoyoverse.com/common/hkrpg_global/announcement/api/'
];
const Q = lang => `game=hkrpg&game_biz=hkrpg_global&lang=${lang}&bundle_id=hkrpg_global&platform=pc&region=prod_official_asia&level=70&uid=800000000`;
let base = null;
for (const b of BASES) { try { const r = await http(`${b}getAnnList?${Q('en')}`); if (r.retcode === 0) { base = b; w('API ok: ' + b + ' tz ' + r.data?.timezone); break; } else w(`API ${b} retcode ${r.retcode} ${r.message}`); } catch (e) { w(`API ${b} lỗi ${e.message}`); } }
if (base) for (const lang of ['en', 'vi']) await tryDo('ann ' + lang, async () => {
  const [l, c] = await Promise.all([http(`${base}getAnnList?${Q(lang)}`), http(`${base}getAnnContent?${Q(lang)}`)]);
  const body = Object.fromEntries([...(c.data?.list || []), ...(c.data?.pic_list || [])].map(x => [x.ann_id, x]));
  const anns = [...(l.data?.list || []).flatMap(g => (g.list || []).map(a => ({ ...a, group: g.type_label }))), ...(l.data?.pic_list || []).flatMap(p => (p.type_list || []).flatMap(t => (t.list || []).map(a => ({ ...a, group: 'pic' }))))];
  w(`\n## ann ${lang}: ${anns.length} thông báo`);
  for (const a of anns) w(`${a.ann_id} [${a.group}] ${a.start_time} → ${a.end_time} | ${String(a.title).replace(/<[^>]+>/g, '')} | banner ${a.banner ? 'có' : 'không'}`);
  if (lang === 'en') {
    for (const a of anns.filter(a => /Warp|Memory of Chaos|Pure Fiction|Apocalyptic|Anomaly|Version \d+\.\d+.*Update|Event/i.test(a.title)).slice(0, 7)) w(`\n### TEXT ${a.ann_id} ${String(a.title).replace(/<[^>]+>/g, '')}\n` + htmlToText(body[a.ann_id]?.content).slice(0, 1400));
  }
});
// HoYoLAB posts (gid 6)
for (const lang of ['en-us', 'vi-vn']) for (const type of [1, 2, 3]) await tryDo(`hylab ${lang} ${type}`, async () => {
  const r = await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=6&page_size=40&type=${type}`, { headers: H(lang) });
  w(`\n## hoyolab ${lang} type ${type} (retcode ${r.retcode})`);
  for (const x of r.data?.list || []) w(`${x.post.post_id} ${new Date(x.post.created_at * 1000).toISOString().slice(0, 10)} | ${x.post.subject} | ${x.cover_list?.[0]?.url ? 'cover' : ''}`);
});
await tryDo('search', async () => { const r = await http(`https://bbs-api-os.hoyolab.com/community/search/wapi/search/post?keyword=${encodeURIComponent('Special Program')}&size=10&gids=6`, { headers: H('en-us') }); w('\n## search Special Program'); for (const x of r.data?.list || []) w(`${x.post.post_id} ${new Date(x.post.created_at * 1000).toISOString().slice(0, 10)} | ${x.post.subject}`); });
// wiki
const WK = 'honkai-star-rail.fandom.com';
await tryDo('wiki codes', async () => { const r = await http(`https://${WK}/api.php?action=parse&page=Redemption_Code&prop=wikitext&format=json`); const t = r.parse?.wikitext?.['*'] || ''; w('\n## wiki Redemption_Code length ' + t.length + '\n' + t.slice(0, 2500)); });
await tryDo('wiki endgame', async () => { for (const p of ['Memory_of_Chaos', 'Pure_Fiction', 'Apocalyptic_Shadow', 'Anomaly_Arbitration']) { const r = await http(`https://${WK}/api.php?action=query&list=prefixsearch&pssearch=${p.replace(/_/g, ' ')}&pslimit=25&format=json`); w(`\n## wiki ${p}: ` + (r.query?.prefixsearch || []).map(x => x.title).join(' | ')); } });
await tryDo('wiki char', async () => { const r = await http(`https://${WK}/api.php?action=query&titles=Castorice&prop=images&imlimit=200&format=json`); w('\n## wiki Castorice images: ' + (Object.values(r.query.pages)[0].images || []).map(i => i.title).filter(t => /Splash|Portrait|Card|Full|Sprite|Art/i.test(t)).join(' | ')); });
// codes and icon
await tryDo('hoyo-codes', async () => { const r = await http('https://hoyo-codes.seria.moe/codes?game=hkrpg'); w('\n## hoyo-codes hkrpg: ' + JSON.stringify(r).slice(0, 800)); });
await tryDo('play', async () => { const h = await http('https://play.google.com/store/apps/details?id=com.HoYoverse.hkrpgoversea&hl=en', { as: 'text' }); w('\n## play og:image ' + (h.match(/property="og:image" content="([^"]+)"/) || [])[1]); });
await mkdir('reports/step9', { recursive: true });
await writeFile('reports/step9/hsr.txt', s);
console.log(s.slice(0, 2500));
