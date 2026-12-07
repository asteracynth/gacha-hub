// Step 7c: ZZZ channel notice, pictures and the text right after each
import { mkdir, writeFile } from 'node:fs/promises';
import { http, picturesWithText } from '../lib/util.mjs';
let s = '';
for (const lang of ['vi', 'en']) {
  const c = await http(`https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/getAnnContent?game=nap&game_biz=nap_global&lang=${lang}&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000`);
  const a = [...c.data.list, ...(c.data.pic_list || [])].find(x => /Limited-Time Channels|Kênh Giới Hạn/i.test(x.title));
  s += `\n## ${lang} ${a.ann_id} ${a.title}\n`;
  for (const p of picturesWithText(a.content)) s += `IMG ${p.src}\nAFTER ${p.after.replace(/\n/g, ' / ')}\n`;
}
await mkdir('reports/step7', { recursive: true });
await writeFile('reports/step7/dump-c.txt', s);
console.log(s);
