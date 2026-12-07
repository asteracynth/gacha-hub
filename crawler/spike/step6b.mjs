import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
let s = '';
for (const [g, base, q] of [['zzz', 'https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/', 'game=nap&game_biz=nap_global&lang=en&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000'], ['gi', 'https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/', 'game=hk4e&game_biz=hk4e_global&lang=en&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000']]) {
  const c = await http(`${base}getAnnContent?${q}`);
  for (const a of c.data?.list || []) {
    const t = htmlToText(a.content);
    if (!/Update (Announcement|Details)/i.test(htmlToText(a.title))) continue;
    const lines = t.split('\n');
    lines.forEach((l, k) => { if (/Shiyu|Deadly Assault|Spiral Abyss|Imaginarium Theater|Stygian/i.test(l)) s += `${g} ${a.ann_id} | ${lines.slice(k, k + 4).join(' / ').slice(0, 400)}\n`; });
  }
}
await mkdir(new URL('../../reports/step6/', import.meta.url), { recursive: true });
await writeFile(new URL('../../reports/step6/endgame.txt', import.meta.url), s);
console.log(s.length);
