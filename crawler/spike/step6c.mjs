import { mkdir, writeFile } from 'node:fs/promises';
import { http } from '../lib/util.mjs';
let s = '';
const A = 'https://zenless-zone-zero.fandom.com/api.php';
for (const pre of ['Shiyu Defense/', 'Deadly Assault/', 'Shiyu Defense: ']) {
  const r = await http(`${A}?action=query&list=allpages&apprefix=${encodeURIComponent(pre)}&aplimit=200&format=json`);
  s += `\n== ${pre}\n` + (r.query?.allpages || []).map(p => p.title).slice(-40).join('\n') + '\n';
}
for (const t of ['Deadly Assault/History', 'Shiyu Defense/History', 'Shiyu Defense/Critical Node/History']) {
  try { const r = await http(`${A}?action=parse&page=${encodeURIComponent(t)}&prop=wikitext&format=json`); const w = r.parse?.wikitext?.['*'] || ''; s += `\n== ${t} (${w.length})\n` + w.split('\n').filter(l => /20\d\d|\|\s*(start|end|date)/i.test(l)).slice(-30).join('\n') + '\n'; } catch (e) { s += `\n== ${t} LỖI ${e.message}\n`; }
}
await mkdir(new URL('../../reports/step6/', import.meta.url), { recursive: true });
await writeFile(new URL('../../reports/step6/shiyu.txt', import.meta.url), s);
console.log(s.length);
