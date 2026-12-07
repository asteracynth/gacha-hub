// Step 7b: TFT set news item around its title; does the in-game notice viewer open in a normal browser?
import { mkdir, writeFile } from 'node:fs/promises';
import { execSync } from 'node:child_process';
import { http } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
try {
  const h = ''; if (0) await http('https://teamfighttactics.leagueoflegends.com/en-us/news/', { as: 'text' });
  for (const m of h.matchAll(/Set \d+ - [A-Z][\w ]+/g)) { w(`\n== ${m[0]} @${m.index}\n` + h.slice(Math.max(0, m.index - 1200), m.index + 600)); break; }
  const g = await http('https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/', { as: 'text' });
  for (const m of g.matchAll(/patch 19\.1/gi)) { w(`\n== game-updates ${m.index}\n` + g.slice(Math.max(0, m.index - 1200), m.index + 400)); break; }
} catch (e) { w('tft LỖI ' + e.message); }
try {
  execSync('npm i --no-save --prefix crawler playwright@1.49.1 && npx -y playwright@1.49.1 install --with-deps chromium', { stdio: 'inherit' });
  const { chromium } = await import(new URL('../node_modules/playwright/index.mjs', import.meta.url));
  const b = await chromium.launch(); const p = await b.newPage();
  const urls = {
    gi: 'https://sdk.hoyoverse.com/hk4e/announcement/index.html?auth_appid=announcement&authkey_ver=1&bundle_id=hk4e_global&channel_id=1&game=hk4e&game_biz=hk4e_global&lang=vi&level=60&platform=pc&region=os_asia&sdk_presentation_style=fullscreen&sdk_screen_transparent=true&uid=800000000&version=7.2#/detail/21892',
    zzz: 'https://sdk.hoyoverse.com/nap/announcement/index.html?auth_appid=announcement&authkey_ver=1&bundle_id=nap_global&channel_id=1&game=nap&game_biz=nap_global&lang=vi&level=60&platform=pc&region=prod_gf_sg&sdk_presentation_style=fullscreen&sdk_screen_transparent=true&uid=1300000000&version=3.4#/detail/267'
  };
  await mkdir('reports/step7', { recursive: true });
  for (const [k, u] of Object.entries(urls)) {
    try { const r = await p.goto(u, { timeout: 30000 }); await p.waitForTimeout(6000); w(`\n== viewer ${k} status ${r && r.status()}\n` + (await p.innerText('body')).slice(0, 800)); await p.screenshot({ path: `reports/step7/viewer-${k}.png` }); } catch (e) { w(`viewer ${k} LỖI ${e.message}`); }
  }
  await b.close();
} catch (e) { w('playwright LỖI ' + e.message); }
await mkdir('reports/step7', { recursive: true });
await writeFile('reports/step7/dump-b.txt', s);
console.log(s.slice(0, 4000));
