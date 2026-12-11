// Step 12: Genshin 7.3 livestream overview post: text and pictures (vi + en)
import { mkdir, writeFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { http, htmlToText } from '../lib/util.mjs';
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l, 'x-rpc-show-translated': 'false' });
let s = '';
const r = await http(`https://bbs-api-os.hoyolab.com/community/search/wapi/search/post?keyword=${encodeURIComponent('Special Program Overview')}&size=10&gids=2`, { headers: H('en-us') });
const posts = (r.data?.list || []).map(x => ({ id: x.post.post_id, t: String(x.post.subject).replace(/<\/?hoyolab>/g, '') }));
s += posts.map(p => `${p.id} ${p.t}`).join('\n') + '\n';
execSync('npm i --prefix /tmp/sx --no-audit --no-fund sharp@0.33.5', { stdio: 'inherit' });
const sharp = (await import('/tmp/sx/node_modules/sharp/lib/index.js')).default;
await mkdir('reports/step12/tiles', { recursive: true });
for (const p of posts.filter(p => /7\.3/.test(p.t)).slice(0, 2)) for (const lang of ['vi-vn']) {
  const d = (await http(`https://bbs-api-os.hoyolab.com/community/post/wapi/getPostFull?post_id=${p.id}`, { headers: H(lang) })).data?.post || {};
  let t = htmlToText(d.post?.content); if (t.length < 40 && d.post?.structured_content) t = JSON.parse(d.post.structured_content).map(o => typeof o.insert === 'string' ? o.insert : (o.insert?.image ? '[IMG]' : '\n')).join('');
  s += `\n## ${p.id} ${lang} ${d.post?.subject}\n${t.slice(0, 1500)}\n` + (d.image_list || []).map(i => `IMAGE ${i.width}x${i.height} ${i.url}`).join('\n') + '\n';
  let n = 0;
  for (const im of (d.image_list || []).slice(0, 3)) {
    const buf = Buffer.from(await (await fetch(im.url, { headers: { Referer: 'https://www.hoyolab.com/' } })).arrayBuffer());
    const m = await sharp(buf).metadata();
    for (let y = 0; y < m.height && n < 14; y += 1400) await sharp(buf).extract({ left: 0, top: y, width: m.width, height: Math.min(1500, m.height - y) }).resize({ width: 700 }).webp({ quality: 65 }).toFile(`reports/step12/tiles/${p.id}-${String(n++).padStart(2, '0')}.webp`);
  }
}
await writeFile('reports/step12/post.txt', s);
console.log(s.slice(0, 3000));
