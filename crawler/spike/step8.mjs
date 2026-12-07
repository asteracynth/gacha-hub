// Step 8: a livestream summary post on HoYoLAB (text, pictures), en + vi
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l, 'x-rpc-show-translated': 'false' });
let s = '';
for (const lang of ['en-us', 'vi-vn']) {
  try {
    const d = (await http('https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=47507255', { headers: H(lang) })).data?.post || {};
    const p = d.post || {};
    s += `\n## ${lang} | ${p.subject} | created ${new Date(p.created_at * 1000).toISOString()} | game ${p.game_id} | author ${d.user?.nickname} | view_type ${p.view_type}\n`;
    let t = htmlToText(p.content);
    if (t.length < 40 && p.structured_content) try { t = JSON.parse(p.structured_content).map(o => typeof o.insert === 'string' ? o.insert : (o.insert?.image ? `[IMG ${o.insert.image}]` : '\n')).join(''); } catch {}
    s += t + '\n';
    for (const i of d.image_list || []) s += `IMAGE ${i.width}x${i.height} ${i.url}\n`;
    s += `TOPICS ${(d.topics || []).map(t => t.name).join(', ')}\n`;
  } catch (e) { s += `${lang} LỖI ${e.message}\n`; }
}
// the news list types where such posts appear
for (const type of [1, 2, 3]) try { const r = await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=8&page_size=30&type=${type}`, { headers: H('en-us') }); s += `\nlist type ${type}: ` + (r.data?.list || []).map(x => `${x.post.post_id} ${x.post.subject}`).join(' || ') + '\n'; } catch (e) { s += `list ${type} LỖI\n`; }
await mkdir('reports/step8', { recursive: true });
await writeFile('reports/step8/post.txt', s);
console.log(s.slice(0, 3000));
