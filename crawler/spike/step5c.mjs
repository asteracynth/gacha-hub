// Step 5c: WuWa Convene and version preview article text.
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
const K = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
const list = await http(K + 'ArticleMenu.json');
let s = '';
for (const re of [/Featured Resonator\/Weapon Convene: Phase/i, /Version Preview/i, /Update Content \|/i]) {
  for (const a of list.filter(x => re.test(x.articleTitle || '')).slice(0, 2)) {
    const d = await http(`${K}article/${a.articleId}.json`);
    const html = String(d.articleContent || '');
    s += `\n=== ${a.articleId} | ${a.createTime} | ${a.articleTitle} | ảnh ${(html.match(/<img/g) || []).length}\n${htmlToText(html).slice(0, 3000)}\n`;
  }
}
await mkdir(new URL('../../reports/step5/', import.meta.url), { recursive: true });
await writeFile(new URL('../../reports/step5/step5c.txt', import.meta.url), s);
console.log(s.length);
