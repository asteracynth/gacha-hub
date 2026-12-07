// Step 8b: cut the tall livestream summary pictures (vi) into readable tiles
import { mkdir } from 'node:fs/promises';
import { execSync } from 'node:child_process';
execSync('npm i --prefix crawler --no-audit --no-fund sharp@0.33.5', { stdio: 'inherit' });
const sharp = (await import(new URL('../node_modules/sharp/lib/index.js', import.meta.url))).default;
const H = { Referer: 'https://www.hoyolab.com/', 'User-Agent': 'Mozilla/5.0' };
const urls = ['https://upload-os-bbs.hoyolab.com/upload/2026/11/20/0/0d608dc24516864291d2c5087dd65e82_560622971593110408.jpeg', 'https://upload-os-bbs.hoyolab.com/upload/2026/11/20/0/6abe010e67bc9a633efc1a4093ae52fa_780404882067707070.jpeg'];
await mkdir('reports/step8/tiles', { recursive: true });
for (const [k, u] of urls.entries()) {
  const buf = Buffer.from(await (await fetch(u, { headers: H })).arrayBuffer());
  const { width, height } = await sharp(buf).metadata();
  const T = 1500;
  for (let y = 0, n = 0; y < height; y += T - 100, n++) await sharp(buf).extract({ left: 0, top: y, width, height: Math.min(T, height - y) }).resize({ width: 760 }).webp({ quality: 70 }).toFile(`reports/step8/tiles/p${k}-${String(n).padStart(2, '0')}.webp`);
}
