// Checks what the official sources return in Vietnamese (titles, dates, structure).
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/131.0 Safari/537.36';
const get = async (u, h = {}) => { const r = await fetch(u, { headers: { 'User-Agent': UA, ...h } }); if (!r.ok) throw new Error(r.status + ' ' + u); return r.json(); };
const strip = s => String(s || '').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const ANN = {
  gi: l => `https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/{fn}?game=hk4e&game_biz=hk4e_global&lang=${l}&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000`,
  zzz: l => `https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/{fn}?game=nap&game_biz=nap_global&lang=${l}&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000`
};
for (const [g, u] of Object.entries(ANN)) {
  for (const lang of ['vi', 'vi-vn']) {
    try {
      const list = await get(u(lang).replace('{fn}', 'getAnnList'));
      const content = await get(u(lang).replace('{fn}', 'getAnnContent'));
      const anns = [...(list.data?.list || []).flatMap(x => x.list || []), ...(list.data?.pic_list || []).flatMap(p => (p.type_list || []).flatMap(t => t.list || []))];
      console.log(`\n=== ${g} lang=${lang} retcode ${list.retcode} (${anns.length} thông báo)`);
      for (const a of anns.slice(0, 30)) console.log(`  ${a.ann_id} | ${strip(a.title)} | ${a.start_time} → ${a.end_time}`);
      const byId = Object.fromEntries([...(content.data?.list || []), ...(content.data?.pic_list || [])].map(c => [c.ann_id, c]));
      for (const a of anns.filter(a => /Cầu Nguyện|Tín Hiệu|Kênh|Sự Kiện|Phiên Bản|Phiên bản|sự kiện/i.test(strip(a.title))).slice(0, 4)) console.log(`  --- ${a.ann_id} nội dung: ${strip(byId[a.ann_id]?.content).slice(0, 700)}`);
    } catch (e) { console.log(`=== ${g} lang=${lang} lỗi ${e.message}`); }
  }
}
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l });
for (const [g, gid] of [['gi', 2], ['zzz', 8], ['pp', 10]]) {
  try {
    const r = await get(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=${gid}&page_size=8&type=1`, H('vi-vn'));
    console.log(`\n=== HoYoLAB ${g} vi-vn retcode ${r.retcode}`);
    for (const x of r.data?.list || []) console.log(`  ${x.post.post_id} | ${x.post.subject} | lang ${x.post.lang || x.post.official_type || ''}`);
    const first = (r.data?.list || []).find(x => /sự kiện|Sự Kiện|Starsea|Cầu|Gọi/i.test(x.post.subject)) || r.data?.list?.[0];
    if (first) { const f = await get(`https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=${first.post.post_id}`, H('vi-vn')); const p = f.data?.post?.post || {}; let t = strip(p.content); if (t.length < 40 && p.structured_content) t = JSON.parse(p.structured_content).map(o => typeof o.insert === 'string' ? o.insert : ' ').join(''); console.log(`  --- nội dung ${first.post.subject}: ${t.slice(0, 600)}`); }
  } catch (e) { console.log(`=== HoYoLAB ${g} lỗi ${e.message}`); }
}
