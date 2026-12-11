// Step 10: structure of gameta.gg Petit Planet events page (robots.txt first)
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
const tryDo = async (k, fn) => { try { await fn(); } catch (e) { w(`${k} LỖI ${e.message}`); } };
const U = 'https://gameta.gg';
await tryDo('robots', async () => { w('## robots.txt\n' + (await http(U + '/robots.txt', { as: 'text' })).slice(0, 1500)); });
let html = '';
await tryDo('page', async () => {
  html = await http(U + '/petit-planet/vi/events/', { as: 'text' });
  w(`\n## page ${html.length} bytes`);
  w('title: ' + (html.match(/<title>([^<]*)/) || [])[1]);
  w('next_data: ' + /__NEXT_DATA__/.test(html) + ' nuxt: ' + /__NUXT__/.test(html) + ' ld+json: ' + (html.match(/application\/ld\+json/g) || []).length);
  const scripts = [...html.matchAll(/<script[^>]+src="([^"]+)"/g)].map(m => m[1]); w('scripts: ' + scripts.slice(0, 12).join(' | '));
  const apis = [...new Set([...html.matchAll(/["'(](\/api\/[^"')\s]+|https:\/\/[a-z0-9.-]*gameta[^"')\s]*api[^"')\s]*)/gi)].map(m => m[1]))]; w('api urls: ' + apis.slice(0, 20).join(' | '));
  const nd = (html.match(/<script id="__NEXT_DATA__"[^>]*>([\s\S]*?)<\/script>/) || [])[1];
  if (nd) { w('\n## __NEXT_DATA__ ' + nd.length + ' bytes\n' + nd.slice(0, 3500)); }
  w('\n## visible text\n' + htmlToText(html).slice(0, 3500));
});
await tryDo('save', async () => { await mkdir('reports/step10', { recursive: true }); await writeFile('reports/step10/page.html', html.slice(0, 400000)); });
await mkdir('reports/step10', { recursive: true });
await writeFile('reports/step10/gameta.txt', s);
console.log(s.slice(0, 2500));
