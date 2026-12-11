// Step 12b: who wrote the search results (official account or not)
import { mkdir, writeFile } from 'node:fs/promises';
import { http } from '../lib/util.mjs';
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l });
let s = '';
for (const [g, kw] of [[2, 'Special Program'], [8, 'Intel Report'], [6, 'Special Program']]) {
  const r = await http(`https://bbs-api-os.hoyolab.com/community/search/wapi/search/post?keyword=${encodeURIComponent(kw)}&size=12&gids=${g}`, { headers: H('en-us') });
  s += `\n## gid ${g} "${kw}"\n`;
  for (const x of r.data?.list || []) s += `${x.post.post_id} | uid ${x.user?.uid} | ${x.user?.nickname} | cert ${JSON.stringify(x.user?.certification || x.user?.certifications || null)} | official ${x.post?.is_official ?? x.is_official ?? '-'} | ${String(x.post.subject).replace(/<\/?hoyolab>/g, '').slice(0, 70)}\n`;
  if (g === 2) s += 'keys of first item: ' + Object.keys(r.data.list[0] || {}).join(',') + ' | user keys: ' + Object.keys(r.data.list[0]?.user || {}).join(',') + '\n';
}
// the official account of Genshin: author of a news post
const n = (await http('https://bbs-api-os.hoyolab.com/community/post/wapi/getNewsList?gids=2&page_size=3&type=1', { headers: H('en-us') })).data?.list?.[0];
s += `\nofficial news author: uid ${n?.user?.uid} ${n?.user?.nickname} cert ${JSON.stringify(n?.user?.certification || null)}\n`;
await mkdir('reports/step12', { recursive: true });
await writeFile('reports/step12/authors.txt', s);
console.log(s);
