// Dumps raw announcement lists + contents (gi, zzz) and a few full HoYoLAB posts (pp) for parser design.
import { mkdir, writeFile } from 'node:fs/promises';
const OUT = new URL('../../reports/source-spike/dump/', import.meta.url);
await mkdir(OUT, { recursive: true });
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const get = async (u, h = {}) => { const r = await fetch(u, { headers: { 'User-Agent': UA, ...h }, signal: AbortSignal.timeout(20000) }); if (!r.ok) throw new Error(r.status + ' ' + u); return r.json(); };
const strip = s => String(s || '').replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n').replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/\n{3,}/g, '\n\n').trim();
const ANN = {
  gi: 'https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/{fn}?game=hk4e&game_biz=hk4e_global&lang=en&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000',
  zzz: 'https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/{fn}?game=nap&game_biz=nap_global&lang=en&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000'
};
for (const [g, u] of Object.entries(ANN)) {
  try {
    const list = await get(u.replace('{fn}', 'getAnnList'));
    const content = await get(u.replace('{fn}', 'getAnnContent'));
    const byId = Object.fromEntries((content.data?.list || []).map(c => [c.ann_id, c]));
    const groups = (list.data?.list || []).map(gr => ({ type_label: gr.type_label, type_id: gr.type_id, anns: (gr.list || []).map(a => ({ ann_id: a.ann_id, title: strip(a.title), subtitle: strip(a.subtitle), start: a.start_time, end: a.end_time, tag_label: a.tag_label, type: a.type, banner: a.banner, content: strip(byId[a.ann_id]?.content).slice(0, 5000), content_banner: byId[a.ann_id]?.banner })) }));
    const meta = Object.fromEntries(Object.entries(list.data || {}).filter(([k]) => k !== 'list').map(([k, v]) => [k, Array.isArray(v) ? v.slice(0, 20) : v]));
    await writeFile(new URL(`ann-${g}.json`, OUT), JSON.stringify({ meta, groups }, null, 1));
    console.log('ann', g, groups.map(x => x.type_label + ':' + x.anns.length).join(', '));
  } catch (e) { console.log('ann', g, 'lỗi', e.message); }
}
const H = { Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': 'en-us' };
for (const [g, gid] of [['pp', 10], ['gi', 2], ['zzz', 8]]) {
  const out = [];
  for (const type of [1, 2, 3]) {
    const list = (await get(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=${gid}&page_size=${g === 'pp' ? 15 : 6}&type=${type}`, H)).data?.list || [];
    for (const x of list) {
      try {
        const full = (await get(`https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=${x.post.post_id}`, H)).data?.post;
        out.push({ type, id: x.post.post_id, subject: x.post.subject, created_at: new Date(x.post.created_at * 1000).toISOString(), cover: x.cover_list?.[0]?.url, images: (full?.image_list || []).slice(0, 4).map(i => i.url), text: strip(full?.post?.content).slice(0, g === 'pp' ? 4000 : 1500), structured: String(full?.post?.structured_content || '').slice(0, 300) });
      } catch (e) { out.push({ id: x.post.post_id, error: e.message }); }
    }
  }
  await writeFile(new URL(`hoyolab-${g}.json`, OUT), JSON.stringify(out, null, 1));
  console.log('hoyolab', g, out.length);
}
// Genshin wiki code rows (to see whether expiry is recorded)
try {
  const r = await get('https://genshin-impact.fandom.com/api.php?action=parse&page=Promotional_Code&prop=wikitext&format=json');
  await writeFile(new URL('wiki-gi-codes.txt', OUT), r.parse?.wikitext?.['*'] || '');
} catch (e) { console.log('wiki', e.message); }
