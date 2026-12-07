// Step 5 source dump: WuWa (Kuro en/vi), TFT/LoL patch schedule, Identity V, endgame reset rules on
// the wikis, HoYoverse livestream posts. Writes reports/step5/*.txt for reading.
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
const OUT = new URL('../../reports/step5/', import.meta.url);
await mkdir(OUT, { recursive: true });
const out = {};
const w = (k, s) => { out[k] = (out[k] || '') + s + '\n'; };
const tryDo = async (k, fn) => { try { await fn(); } catch (e) { w(k, 'LỖI ' + e.message); } };

// --- WuWa ---
const K = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/';
for (const lang of ['en', 'vi']) await tryDo('ww', async () => {
  const m = await http(`${K}${lang}/ArticleMenu.json`);
  const list = Array.isArray(m) ? m : m.data || [];
  w('ww', `=== ${lang}: ${list.length} bài; khoá: ${Object.keys(list[0] || {}).join(',')}`);
  for (const a of list.slice(0, 45)) w('ww', `${a.articleId} | ${a.createTime} | type ${a.articleType} ${a.articleTypeName || ''} | ${a.articleTitle}`);
  for (const re of [/Convene/i, /Patch Notes|Version \d\.\d.*(Update|Maintenance)/i, /Tower of Adversity|Whimpering|Thousand Gateways/i]) {
    const a = list.find(x => re.test(x.articleTitle || ''));
    if (!a) continue;
    const d = await http(`${K}${lang}/article/${a.articleId}.json`);
    const html = String(d.articleContent || d.content || '');
    w('ww', `--- ${lang} ${a.articleTitle} (ảnh: ${(html.match(/<img/g) || []).length})\n${htmlToText(html).slice(0, 2500)}`);
  }
});
// --- TFT / LoL patch schedule (TFT ships with League patches) ---
for (const u of ['https://support-leagueoflegends.riotgames.com/hc/en-us/articles/360018987893-Patch-Schedule-League-of-Legends', 'https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/', 'https://www.leagueoflegends.com/en-us/news/tags/patch-notes/'])
  await tryDo('tft', async () => { const h = await http(u, { as: 'text' }); const t = htmlToText(h); w('tft', `=== ${u} (${h.length} byte, __NEXT_DATA__: ${h.includes('__NEXT_DATA__')})\n${t.slice(0, 2500)}`); const nd = h.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/); if (nd) { const s = nd[1]; const hits = [...s.matchAll(/"title":"([^"]{5,120})"[^}]{0,400}?"(?:publishedAt|date)":"([^"]+)"/g)].slice(0, 25); w('tft', 'NEXT_DATA: ' + hits.map(h => `${h[2]} ${h[1]}`).join('\n')); } });
// --- Identity V ---
for (const u of ['https://www.identityvgame.com/news/', 'https://www.identityvgame.com/news/index.html', 'https://www.identityvgame.com/m/news/', 'https://id5.163.com/news/', 'https://id5.fandom.com/api.php?action=query&list=recentchanges&rcnamespace=0&rclimit=40&format=json', 'https://id5.fandom.com/api.php?action=query&list=search&srsearch=season%2045&srlimit=10&format=json', 'https://id5.fandom.com/api.php?action=query&list=search&srsearch=essence%20event%202026&srlimit=10&format=json'])
  await tryDo('idv', async () => { const h = await http(u, { as: 'text' }); w('idv', `=== ${u} (${h.length} byte)\n${(u.includes('api.php') ? h : htmlToText(h)).slice(0, 2000)}`); });
// --- endgame reset rules on the wikis ---
for (const [host, page] of [['genshin-impact.fandom.com', 'Spiral_Abyss'], ['genshin-impact.fandom.com', 'Imaginarium_Theater'], ['genshin-impact.fandom.com', 'Stygian_Onslaught'], ['zenless-zone-zero.fandom.com', 'Shiyu_Defense'], ['zenless-zone-zero.fandom.com', 'Deadly_Assault'], ['wutheringwaves.fandom.com', 'Tower_of_Adversity'], ['wutheringwaves.fandom.com', 'Whimpering_Wastes'], ['wutheringwaves.fandom.com', 'Thousand_Gateways'], ['id5.fandom.com', 'Season']])
  await tryDo('endgame', async () => { const r = await http(`https://${host}/api.php?action=parse&page=${page}&prop=wikitext&format=json&redirects=1`); const t = r.parse?.wikitext?.['*'] || ''; const lines = t.split('\n').filter(l => /reset|refresh|every|cycle|period|rotat|schedule|UTC|server time|16th|1st/i.test(l)).slice(0, 25); w('endgame', `=== ${host} ${page} (${t.length} ký tự)\n${lines.join('\n').slice(0, 3000)}`); });
// --- HoYoverse livestream (Special Program) posts ---
const H = { Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': 'en-us' };
for (const [g, gid] of [['gi', 2], ['zzz', 8], ['pp', 10]]) await tryDo('live', async () => {
  for (const type of [1, 2, 3]) {
    const l = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=${gid}&page_size=40&type=${type}`, { headers: H })).data?.list || [];
    for (const x of l.filter(x => /Special Program|Livestream|live stream|Program/i.test(x.post.subject)).slice(0, 3)) {
      const p = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=${x.post.post_id}`, { headers: H })).data?.post?.post || {};
      let t = htmlToText(p.content); if (t.length < 40 && p.structured_content) t = JSON.parse(p.structured_content).map(o => typeof o.insert === 'string' ? o.insert : ' ').join('');
      w('live', `=== ${g} type ${type} | ${new Date(x.post.created_at * 1000).toISOString()} | ${x.post.subject}\n${t.slice(0, 900)}`);
    }
  }
});
for (const [k, v] of Object.entries(out)) await writeFile(new URL(`${k}.txt`, OUT), v);
console.log(Object.keys(out).map(k => `${k}: ${out[k].length} ký tự`).join('\n'));
