// Step 5b: current endgame cycles (ZZZ, WuWa) and Identity V season/event pages on the wikis.
import { mkdir, writeFile } from 'node:fs/promises';
import { http } from '../lib/util.mjs';
const OUT = new URL('../../reports/step5/', import.meta.url);
await mkdir(OUT, { recursive: true });
let s = '';
const wt = async (host, page) => (await http(`https://${host}/api.php?action=parse&page=${encodeURIComponent(page)}&prop=wikitext&format=json&redirects=1`)).parse?.wikitext?.['*'] || '';
const dated = t => t.split('\n').filter(l => /20(25|26|27)|Version \d|start|end|duration|period/i.test(l));
for (const [host, page] of [['zenless-zone-zero.fandom.com', 'Shiyu Defense/Critical Node'], ['zenless-zone-zero.fandom.com', 'Deadly Assault'], ['zenless-zone-zero.fandom.com', 'Shiyu Defense/History'], ['wutheringwaves.fandom.com', 'Tower of Adversity'], ['wutheringwaves.fandom.com', 'Whimpering Wastes'], ['wutheringwaves.fandom.com', 'Tower of Adversity/History'], ['genshin-impact.fandom.com', 'Imaginarium Theater/Seasons'], ['id5.fandom.com', 'Season 45'], ['id5.fandom.com', 'Thanksgiving/2026']]) {
  try { const t = await wt(host, page); s += `\n=== ${host} | ${page} (${t.length})\n` + dated(t).slice(-45).join('\n').slice(0, 4000) + '\n'; }
  catch (e) { s += `\n=== ${host} | ${page} LỖI ${e.message}\n`; }
}
// Identity V: pages edited recently that look like events
try {
  const r = await http('https://id5.fandom.com/api.php?action=query&list=search&srsearch=%222026%22+event&srlimit=30&srsort=last_edit_desc&format=json');
  s += '\n=== id5 tìm event 2026\n' + (r.query?.search || []).map(x => `${x.timestamp} | ${x.title}`).join('\n') + '\n';
  const c = await http('https://id5.fandom.com/api.php?action=query&list=categorymembers&cmtitle=Category:Events&cmsort=timestamp&cmdir=desc&cmlimit=30&format=json');
  s += '\n=== id5 Category:Events mới nhất\n' + (c.query?.categorymembers || []).map(x => x.title).join('\n') + '\n';
} catch (e) { s += 'id5 LỖI ' + e.message; }
await writeFile(new URL('step5b.txt', OUT), s);
console.log(s.length);
