// Step 8c: where does the livestream summary post appear? official account post list, search, news types
import { mkdir, writeFile } from 'node:fs/promises';
import { http } from '../lib/util.mjs';
const H = l => ({ Origin: 'https://www.hoyolab.com', Referer: 'https://www.hoyolab.com/', 'x-rpc-language': l, 'x-rpc-show-translated': 'false' });
const A = 'https://bbs-api-os.hoyolab.com/community/';
let s = '';
const tryDo = async (k, fn) => { try { s += `\n## ${k}\n` + await fn() + '\n'; } catch (e) { s += `\n## ${k} LỖI ${e.message}\n`; } };
const d = (await http(`${A}post/wapi/getPostFull?post_id=47507255`, { headers: H('en-us') })).data;
const uid = d.user?.uid; s += `uid ${uid} classification ${JSON.stringify(d.post?.classification_id ?? d.classification)} type ${d.post?.post_type} sub ${d.post?.sub_type}\n`;
const fmt = l => (l || []).map(x => `${x.post.post_id} ${new Date(x.post.created_at * 1000).toISOString().slice(0, 10)} ${x.post.subject}`).join('\n');
await tryDo('userPost', async () => fmt((await http(`${A}post/wapi/userPost?size=40&uid=${uid}`, { headers: H('en-us') })).data?.list));
await tryDo('userPost vi', async () => fmt((await http(`${A}post/wapi/userPost?size=40&uid=${uid}`, { headers: H('vi-vn') })).data?.list));
await tryDo('search', async () => fmt((await http(`${A}search/wapi/search/post?keyword=${encodeURIComponent('Intel Report')}&size=20&gids=8`, { headers: H('en-us') })).data?.list));
for (const t of [4, 5, 6]) await tryDo('news type ' + t, async () => fmt((await http(`${A}post/wapi/getNewsList?gids=8&page_size=40&type=${t}`, { headers: H('en-us') })).data?.list));
for (const t of [1, 2, 3]) await tryDo('news type ' + t + ' page 40', async () => { const l = (await http(`${A}post/wapi/getNewsList?gids=8&page_size=40&type=${t}`, { headers: H('en-us') })).data?.list || []; return `${l.length} bài, có 47507255: ${l.some(x => x.post.post_id == '47507255')}; cũ nhất ${l.length ? new Date(l[l.length - 1].post.created_at * 1000).toISOString().slice(0, 10) : ''}`; });
await tryDo('gi userPost', async () => { const g = (await http(`${A}post/wapi/getNewsList?gids=2&page_size=5&type=1`, { headers: H('en-us') })).data?.list?.[0]; const gu = (await http(`${A}post/wapi/getPostFull?post_id=${g.post.post_id}`, { headers: H('en-us') })).data.user.uid; return `uid ${gu}\n` + fmt((await http(`${A}post/wapi/userPost?size=40&uid=${gu}`, { headers: H('en-us') })).data?.list).split('\n').filter(x => /Special Program|Livestream/i.test(x)).join('\n'); });
await mkdir('reports/step8', { recursive: true });
await writeFile('reports/step8/where.txt', s);
console.log(s);
