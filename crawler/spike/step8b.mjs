// Step 8b: cut the tall livestream summary pictures (vi) into readable tiles
import { mkdir } from 'node:fs/promises';
import { execSync } from 'node:child_process';
execSync('npm i --prefix /tmp/sx --no-audit --no-fund sharp@0.33.5', { stdio: 'inherit' });
const sharp = (await import('/tmp/sx/node_modules/sharp/lib/index.js')).default;
const H = { Referer: 'https://www.hoyolab.com/', 'User-Agent': 'Mozilla/5.0' };
const urls = ['https://upload-os-bbs.hoyolab.com/upload/2026/11/27/2b30e381223e2ae30ffd16708568133a_1103192279132583659.jpg'];
await mkdir('reports/step8/tiles', { recursive: true });
for (const [k, u] of urls.entries()) {
  const buf = Buffer.from(await (await fetch(u, { headers: H })).arrayBuffer());
  const { width, height } = await sharp(buf).metadata();
  const T = 1500;
  for (let y = 0, n = 0; y < height; y += T - 100, n++) await sharp(buf).extract({ left: 0, top: y, width, height: Math.min(T, height - y) }).resize({ width: 760 }).webp({ quality: 70 }).toFile(`reports/step8/tiles/n${k}-${String(n).padStart(2, '0')}.webp`);
}
