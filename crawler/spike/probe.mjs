// Step 0b: source spike. Tries every candidate source once and reports what each one gives:
// reachable or not, how many entries, whether they carry dates and images, and a trimmed sample.
// Output: reports/source-spike/{report.md, summary.json, samples/<id>.json}
// Run: node crawler/spike/probe.mjs   (Playwright is optional; JS pages are skipped without it)
import { mkdir, writeFile } from 'node:fs/promises';

const OUT = new URL('../../reports/source-spike/', import.meta.url);
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36';
const results = [];
await mkdir(new URL('samples/', OUT), { recursive: true });
let browser = null;

async function get(url, { headers = {}, type = 'json', timeout = 20000 } = {}) {
  const r = await fetch(url, { headers: { 'User-Agent': UA, 'Accept-Language': 'en-US,en;q=0.9', ...headers }, signal: AbortSignal.timeout(timeout), redirect: 'follow' });
  const body = type === 'json' ? await r.text() : type === 'buf' ? Buffer.from(await r.arrayBuffer()) : await r.text();
  if (!r.ok) throw new Error(`HTTP ${r.status} ${url}`);
  return { status: r.status, ctype: r.headers.get('content-type') || '', body: type === 'json' ? JSON.parse(body) : body };
}
const trim = (v, n = 400) => typeof v === 'string' ? (v.length > n ? v.slice(0, n) + '…' : v) : v;
const deep = (o, depth = 0) => {
  if (depth > 6) return '…';
  if (Array.isArray(o)) return o.slice(0, 5).map(x => deep(x, depth + 1));
  if (o && typeof o === 'object') return Object.fromEntries(Object.entries(o).slice(0, 40).map(([k, v]) => [k, deep(v, depth + 1)]));
  return trim(o);
};

// entries: [{title, date?, start?, end?, img?, url?}]
async function probe(id, game, label, fn) {
  const t0 = Date.now();
  const rec = { id, game, label, ok: false, ms: 0, count: 0, withDates: 0, withImg: 0, imgCheck: null, note: '', error: null, titles: [] };
  try {
    const { entries = [], raw, note = '' } = await fn();
    rec.ok = true;
    rec.count = entries.length;
    rec.withDates = entries.filter(e => e.date || e.start || e.end).length;
    rec.withImg = entries.filter(e => e.img).length;
    rec.titles = entries.slice(0, 8).map(e => [e.title, e.start || e.date || '', e.end || ''].filter(Boolean).join(' | '));
    rec.note = note;
    const img = entries.find(e => e.img)?.img;
    if (img) {
      try { const r = await get(img, { type: 'buf', timeout: 15000 }); rec.imgCheck = `${r.ctype} ${Math.round(r.body.length / 1024)} KB`; }
      catch (e) { rec.imgCheck = 'tải ảnh lỗi: ' + e.message; }
    }
    await writeFile(new URL(`samples/${id}.json`, OUT), JSON.stringify({ entries: entries.slice(0, 15), raw: deep(raw) }, null, 1));
  } catch (e) {
    rec.error = String(e && e.message || e).slice(0, 300);
  }
  rec.ms = Date.now() - t0;
  results.push(rec);
  console.log(`${rec.ok ? 'OK  ' : 'FAIL'} ${id}: ${rec.ok ? `${rec.count} mục, ${rec.withDates} có ngày, ${rec.withImg} có ảnh` : rec.error}`);
}

async function page(url, extract, { wait = 4000 } = {}) {
  if (!browser) throw new Error('không có Playwright');
  const p = await browser.newPage({ userAgent: UA, locale: 'en-US' });
  try {
    await p.goto(url, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await p.waitForTimeout(wait);
    return await p.evaluate(extract);
  } finally { await p.close(); }
}
const linksExtract = () => [...document.querySelectorAll('a')].map(a => ({ title: (a.innerText || a.title || '').trim().replace(/\s+/g, ' ').slice(0, 160), url: a.href, img: a.querySelector('img')?.src || '' })).filter(x => x.title.length > 12);

// ---------------- HoYoLAB community (gi 2, zzz 8, pp 10) ----------------
const HOYO_H = { Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': 'en-us', 'x-rpc-show-translated': 'false' };
for (const [game, gid] of [['gi', 2], ['zzz', 8], ['pp', 10]]) {
  for (const [type, tname] of [[1, 'notices'], [2, 'events'], [3, 'info']]) {
    await probe(`hoyolab-${game}-${tname}`, game, `HoYoLAB ${tname} (gid ${gid})`, async () => {
      const r = await get(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=${gid}&page_size=15&type=${type}`, { headers: HOYO_H });
      const list = r.body?.data?.list || [];
      const entries = list.map(x => ({ title: x.post?.subject, date: x.post?.created_at ? new Date(x.post.created_at * 1000).toISOString() : '', url: `https://www.hoyolab.com/article/${x.post?.post_id}`, img: x.cover_list?.[0]?.url || x.image_list?.[0]?.url || '', id: x.post?.post_id }));
      return { entries, raw: list[0], note: `retcode ${r.body?.retcode}` };
    });
  }
}
await probe('hoyolab-gi-postfull', 'gi', 'HoYoLAB nội dung đầy đủ 1 bài', async () => {
  const list = (await get('https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=2&page_size=5&type=1', { headers: HOYO_H })).body?.data?.list || [];
  const id = list[0]?.post?.post_id; if (!id) throw new Error('không lấy được post_id');
  const r = await get(`https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=${id}`, { headers: HOYO_H });
  const post = r.body?.data?.post?.post || {};
  const text = String(post.content || '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ');
  return { entries: [{ title: post.subject, date: post.created_at ? new Date(post.created_at * 1000).toISOString() : '', img: r.body?.data?.post?.image_list?.[0]?.url || '' }], raw: { subject: post.subject, contentLength: text.length, contentStart: text.slice(0, 1500), keys: Object.keys(r.body?.data?.post || {}) }, note: `nội dung ${text.length} ký tự` };
});

// ---------------- HoYoverse in-game announcements (structured start/end) ----------------
const ANN = {
  gi: ['https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/getAnnList?game=hk4e&game_biz=hk4e_global&lang=en&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000', 'https://sg-hk4e-api-static.hoyoverse.com/common/hk4e_global/announcement/api/getAnnList?game=hk4e&game_biz=hk4e_global&lang=en&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000'],
  zzz: ['https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/getAnnList?game=nap&game_biz=nap_global&lang=en&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000', 'https://announcement-api.mihoyo.com/common/nap_global/announcement/api/getAnnList?game=nap&game_biz=nap_global&lang=en&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000']
};
for (const [game, urls] of Object.entries(ANN)) {
  await probe(`ann-${game}`, game, 'Thông báo trong game (API announcement)', async () => {
    let last;
    for (const u of urls) {
      try {
        const r = await get(u);
        const groups = r.body?.data?.list || [];
        const entries = groups.flatMap(g => (g.list || []).map(a => ({ title: a.title || a.subtitle, start: a.start_time, end: a.end_time, img: a.banner || a.img || '', kind: a.type_label, id: a.ann_id })));
        if (entries.length) return { entries, raw: groups[0]?.list?.[0], note: `từ ${new URL(u).host}, retcode ${r.body?.retcode}` };
        last = new Error(`rỗng, retcode ${r.body?.retcode} ${r.body?.message || ''}`);
      } catch (e) { last = e; }
    }
    throw last;
  });
}

// ---------------- Kuro Games (ww) ----------------
await probe('kuro-ww-menu', 'ww', 'Kuro JSON chính thức (ArticleMenu)', async () => {
  const base = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
  const r = await get(base + 'ArticleMenu.json');
  const list = Array.isArray(r.body) ? r.body : r.body?.data || r.body?.articleList || [];
  const entries = list.slice(0, 30).map(a => ({ title: a.articleTitle || a.title, date: a.createTime || a.startTime || '', img: a.articleCover || a.cover || a.suggestCover || '', id: a.articleId || a.id, kind: a.articleTypeName || a.articleType }));
  let note = '';
  const id = entries[0]?.id;
  if (id) { try { const d = await get(`${base}article/${id}.json`); const txt = String(d.body?.articleContent || d.body?.content || JSON.stringify(d.body)).replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' '); note = `bài ${id}: ${txt.length} ký tự nội dung`; } catch (e) { note = 'đọc bài lỗi: ' + e.message; } }
  return { entries, raw: list[0], note };
});
await probe('kuro-ww-mirror', 'ww', 'Mirror TheLovinator1/wutheringwaves', async () => {
  const r = await get('https://api.github.com/repos/TheLovinator1/wutheringwaves/contents/', { headers: { Accept: 'application/vnd.github+json' } });
  return { entries: r.body.map(f => ({ title: f.name, url: f.html_url })), raw: r.body.slice(0, 5).map(f => f.name), note: 'liệt kê file của repo mirror' };
});

// ---------------- Fandom wikis (codes, events, versions) ----------------
const WIKI = { gi: 'genshin-impact.fandom.com', zzz: 'zenless-zone-zero.fandom.com', ww: 'wutheringwaves.fandom.com', idv: 'id5.fandom.com', pp: 'petit-planet.fandom.com', tft: 'leagueoflegends.fandom.com' };
for (const [game, host] of Object.entries(WIKI)) {
  await probe(`wiki-${game}-search`, game, `Wiki ${host}: tìm trang code/event`, async () => {
    const q = async s => (await get(`https://${host}/api.php?action=query&list=search&srsearch=${encodeURIComponent(s)}&srlimit=5&format=json`)).body?.query?.search || [];
    const hits = [...await q(game === 'tft' ? 'TFT patch' : 'redemption code'), ...await q(game === 'tft' ? 'Teamfight Tactics set' : 'event')];
    return { entries: hits.map(h => ({ title: h.title, url: `https://${host}/wiki/${encodeURIComponent(h.title.replace(/ /g, '_'))}` })), raw: hits.slice(0, 3) };
  });
}
await probe('wiki-gi-codes', 'gi', 'Wiki Genshin: trang Promotional Code (có hạn code?)', async () => {
  const r = await get('https://genshin-impact.fandom.com/api.php?action=parse&page=Promotional_Code&prop=wikitext&format=json');
  const wt = r.body?.parse?.wikitext?.['*'] || '';
  const rows = wt.split('\n').filter(l => /Code Row|\{\{Code/i.test(l)).slice(0, 15);
  return { entries: rows.map(l => ({ title: l.slice(0, 160) })), raw: { length: wt.length, start: wt.slice(0, 2500) }, note: `wikitext ${wt.length} ký tự` };
});
await probe('wiki-gi-events', 'gi', 'Wiki Genshin: Category:Current Events', async () => {
  const r = await get('https://genshin-impact.fandom.com/api.php?action=query&list=categorymembers&cmtitle=Category:Current_Events&cmlimit=30&format=json');
  return { entries: (r.body?.query?.categorymembers || []).map(m => ({ title: m.title })), raw: r.body?.query };
});
await probe('wiki-gi-upcoming', 'gi', 'Wiki Genshin: nhân vật sắp ra (Category:Upcoming Characters)', async () => {
  const r = await get('https://genshin-impact.fandom.com/api.php?action=query&list=categorymembers&cmtitle=Category:Upcoming_Characters&cmlimit=30&format=json');
  const m = r.body?.query?.categorymembers || [];
  let img = '';
  if (m[0]) { const i = await get(`https://genshin-impact.fandom.com/api.php?action=query&titles=${encodeURIComponent(m[0].title)}&prop=pageimages&pithumbsize=400&format=json`); img = Object.values(i.body?.query?.pages || {})[0]?.thumbnail?.source || ''; }
  return { entries: m.map((x, k) => ({ title: x.title, img: k === 0 ? img : '' })), raw: r.body?.query };
});

// ---------------- Leaks / beta (community) ----------------
for (const g of ['gi', 'zzz', 'ww']) {
  await probe(`hakushin-${g}`, g, 'Hakush.in (datamine, cộng đồng)', async () => {
    const r = await get(`https://api.hakush.in/${g}/new.json`);
    const b = r.body;
    const entries = Object.entries(b || {}).flatMap(([k, v]) => Array.isArray(v) ? v.slice(0, 5).map(x => ({ title: `${k}: ${typeof x === 'object' ? JSON.stringify(x).slice(0, 80) : x}` })) : [{ title: `${k}: ${String(v).slice(0, 80)}` }]);
    return { entries, raw: b };
  });
}
await probe('reddit-gi-leaks', 'gi', 'Reddit r/Genshin_Impact_Leaks', async () => {
  const r = await get('https://www.reddit.com/r/Genshin_Impact_Leaks/new.json?limit=10', { headers: { 'User-Agent': 'gacha-radar-spike/0.1' } });
  return { entries: (r.body?.data?.children || []).map(c => ({ title: c.data.title, date: new Date(c.data.created_utc * 1000).toISOString(), img: c.data.preview?.images?.[0]?.source?.url?.replace(/&amp;/g, '&') || '' })), raw: r.body?.data?.children?.[0]?.data && Object.keys(r.body.data.children[0].data) };
});

// ---------------- Steam ----------------
await probe('steam-price-vn', 'offline', 'Steam appdetails cc=vn (inZOI)', async () => {
  const r = await get('https://store.steampowered.com/api/appdetails?appids=2456740&cc=vn&l=english');
  const d = r.body?.['2456740']?.data || {};
  return { entries: [{ title: d.name, img: d.header_image, price: d.price_overview?.final_formatted, currency: d.price_overview?.currency, discount: d.price_overview?.discount_percent }], raw: d.price_overview, note: `tiền tệ ${d.price_overview?.currency || 'không có'}, giá ${d.price_overview?.final_formatted || '?'}` };
});
await probe('steam-news', 'offline', 'Steam GetNewsForApp (Stardew Valley)', async () => {
  const r = await get('https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=413150&count=5&maxlength=300&format=json');
  return { entries: (r.body?.appnews?.newsitems || []).map(n => ({ title: n.title, date: new Date(n.date * 1000).toISOString(), url: n.url })), raw: r.body?.appnews?.newsitems?.[0] };
});
await probe('steam-search', 'offline', 'Steam storesearch (Graveyard Keeper 2)', async () => {
  const r = await get('https://store.steampowered.com/api/storesearch/?term=Graveyard%20Keeper%202&cc=vn&l=english');
  return { entries: (r.body?.items || []).map(i => ({ title: `${i.name} (appid ${i.id})`, img: i.tiny_image })), raw: r.body?.items?.[0] };
});

// ---------------- JS-rendered pages (Playwright) ----------------
try { const { chromium } = await import('playwright'); browser = await chromium.launch(); } catch (e) { console.log('Playwright không có, bỏ qua trang JS:', e.message); }
await probe('riot-tft-schedule', 'tft', 'Riot: lịch patch TFT', async () => {
  const r = await page('https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/', linksExtract);
  return { entries: r.filter(x => /patch|notes|set/i.test(x.title + x.url)).slice(0, 20), raw: r.slice(0, 10), note: 'trang tin game-updates TFT' };
});
await probe('riot-tft-patch-page', 'tft', 'Riot support: Patch schedule', async () => {
  let last;
  for (const url of ['https://support.riotgames.com/tft/events/patch-schedule-teamfighttactics', 'https://support-teamfighttactics.riotgames.com/hc/en-us/search?query=patch%20schedule']) {
    try {
      const r = await page(url, () => ({ text: document.body.innerText, links: [...document.querySelectorAll('a')].map(a => ({ title: a.innerText.trim(), url: a.href })).filter(x => /patch|schedule/i.test(x.title)) }));
      const dates = [...new Set(r.text.match(/\b(?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? \d{1,2}(?:, \d{4})?/g) || [])];
      if (r.text.length > 300) return { entries: [...dates.map(d => ({ title: 'ngày trong trang', date: d })), ...r.links.slice(0, 10)], raw: { url, text: r.text.slice(0, 2500) }, note: `${url}: ${r.text.length} ký tự, ${dates.length} ngày` };
      last = new Error(`${url}: trang gần như trống`);
    } catch (e) { last = e; }
  }
  throw last;
});
for (const [id, url] of [['idv-global', 'https://www.identityvgame.com/news/'], ['idv-163', 'https://id5.163.com/news/']]) {
  await probe(id, 'idv', `Identity V: ${new URL(url).host}`, async () => {
    const r = await page(url, linksExtract);
    return { entries: r.slice(0, 25), raw: r.slice(0, 10), note: 'link đọc được sau khi chạy JS' };
  });
}
await probe('hoyolab-web-render', 'gi', 'HoYoLAB trang bài viết (render JS)', async () => {
  const list = (await get('https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=2&page_size=3&type=1', { headers: HOYO_H })).body?.data?.list || [];
  const url = `https://www.hoyolab.com/article/${list[0]?.post?.post_id}`;
  const r = await page(url, () => ({ title: document.title, text: document.body.innerText.slice(0, 1500), imgs: [...document.images].map(i => i.src).filter(s => /upload|hoyolab/.test(s)).slice(0, 5) }), { wait: 6000 });
  return { entries: [{ title: r.title, img: r.imgs[0] || '' }], raw: r, note: `đọc được ${r.text.length} ký tự sau khi render` };
});
if (browser) await browser.close();

// ---------------- report ----------------
const by = {};
for (const r of results) (by[r.game] = by[r.game] || []).push(r);
const NAMES = { gi: 'Genshin', zzz: 'ZZZ', ww: 'WuWa', idv: 'Identity V', pp: 'Petit Planet', tft: 'TFT', offline: 'Offline (Steam)' };
let md = `# Báo cáo kiểm tra nguồn (bước 0b)\n\nChạy lúc ${new Date().toISOString()} trên GitHub Actions. ${results.filter(r => r.ok).length}/${results.length} nguồn truy cập được.\n\n`;
for (const [g, rs] of Object.entries(by)) {
  md += `## ${NAMES[g] || g}\n\n| Nguồn | Kết quả | Mục | Có ngày | Có ảnh | Tải ảnh | Ghi chú |\n|---|---|---|---|---|---|---|\n`;
  for (const r of rs) md += `| ${r.label} \`${r.id}\` | ${r.ok ? 'OK' : 'Lỗi'} | ${r.count} | ${r.withDates} | ${r.withImg} | ${r.imgCheck || ''} | ${(r.ok ? r.note : r.error || '').replace(/\|/g, '/')} |\n`;
  md += '\n';
  for (const r of rs.filter(r => r.titles.length)) md += `<details><summary>${r.id}: ví dụ</summary>\n\n${r.titles.map(t => '- ' + String(t).replace(/\n/g, ' ')).join('\n')}\n\n</details>\n\n`;
}
await writeFile(new URL('report.md', OUT), md);
await writeFile(new URL('summary.json', OUT), JSON.stringify(results, null, 1));
console.log('\nĐã ghi reports/source-spike/report.md');
