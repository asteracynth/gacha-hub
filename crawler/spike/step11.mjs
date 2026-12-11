// Step 11: clean art for Star Rail banners: Aha (name with a star) and Light Cones
import { mkdir, writeFile } from 'node:fs/promises';
import { http } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
const WK = 'honkai-star-rail.fandom.com';
const tryDo = async (k, fn) => { try { await fn(); } catch (e) { w(`${k} LỖI ${e.message}`); } };
for (const q of ['Aeon ★ Aha', 'Aha', 'Along the Passing Shore', 'Brighter Than the Sun', 'Before Dawn', 'Upon the First Echo of "Aha"']) await tryDo(q, async () => {
  const os = await http(`https://${WK}/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=4&namespace=0&format=json`);
  w(`\n## "${q}" -> ${(os[1] || []).join(' | ')}`);
  const title = (os[1] || [])[0]; if (!title) return;
  const r = await http(`https://${WK}/api.php?action=query&titles=${encodeURIComponent(title)}&prop=images&imlimit=200&format=json`);
  const files = (Object.values(r.query?.pages || {})[0]?.images || []).map(i => i.title);
  w(files.filter(f => !/Icon|Side|Namecard|Sticker|Emote|Chibi|Profile|Story|Quest|Rank|Element|Path|Stat/i.test(f)).slice(0, 25).join(' | '));
});
await mkdir('reports/step11', { recursive: true });
await writeFile('reports/step11/art.txt', s);
console.log(s.slice(0, 1500));
