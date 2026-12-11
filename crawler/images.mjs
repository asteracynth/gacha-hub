// Downloads official art once, resizes it to WebP and serves it from data/img/.
// Items keep the original address in imgSrc; img becomes the local path the app reads.
import { createHash } from 'node:crypto';
import { mkdir, writeFile, readdir, unlink, access } from 'node:fs/promises';
import { http, log } from './lib/util.mjs';
import { faceCrop } from './face.mjs';
import { cleanRegion, cropClean } from './clean.mjs';

const ROOT = new URL('../data/img/', import.meta.url);
let sharp = null;
try { sharp = (await import('sharp')).default; } catch { log('sharp không có, lưu ảnh gốc'); }

const exists = p => access(p).then(() => true, () => false);

export async function localizeImages(records, { width = 720, quality = 82, referer = {}, ask = null } = {}) {
  let fetched = 0, failed = 0, retries = 6;
  for (const r of records) {
    const src = r.imgSrc || (typeof r.img === 'string' && r.img.startsWith('https://') ? r.img : '');
    if (!src) continue;
    const w = r.imgW || width;
    const h = k => createHash('sha1').update(k).digest('hex').slice(0, 14) + (sharp ? '.webp' : '');
    const dir = new URL(`${r.game || 'misc'}/`, ROOT);
    r.imgSrc = src;
    // face crops: one located by Claude is kept for good; a guessed one (cascade or fallback) is kept
    // too, but tried again with Claude on later runs (a few per run) until Claude finds the face
    let name = r.faceCrop ? h(`${src}|face-v5`) : h(`${src}|${w}|${quality}${r.band ? '|band' + r.band.join('-') : ''}`);
    if (await exists(new URL(name, dir))) { r.img = `img/${r.game || 'misc'}/${name}`; continue; }
    let kept = '';
    if (r.faceCrop) {
      const guess = h(`${src}|face-v5|guess`);
      if (await exists(new URL(guess, dir))) { kept = `img/${r.game || 'misc'}/${guess}`; if (!(ask && retries-- > 0)) { r.img = kept; continue; } }
    }
    try {
      const host = new URL(src).hostname;
      const ref = r.referer || referer[host];
      const { buf } = await http(src, { as: 'buf', headers: ref ? { Referer: ref, Accept: 'image/avif,image/webp,image/*,*/*' } : {}, timeout: 30000 });
      await mkdir(dir, { recursive: true });
      let out;
      if (!sharp) out = buf;
      else if (r.faceCrop) {
        const c = await faceCrop(sharp, buf, 480, /Weapon_|Sword|W-Engine/i.test(src) ? null : ask);
        out = c.out;
        if (!/^claude/.test(c.by)) name = h(`${src}|face-v5|guess`);
        log('ảnh mặt', src.split('/').filter(x => /\.(png|jpe?g|webp)$/i.test(x))[0] || src.slice(-40), '→', c.by);
      } else if (r.band) { // a horizontal band of a tall picture (head and shoulders of a splash art)
        const m = await sharp(buf).metadata(), top = Math.round(m.height * r.band[0]), hh = Math.round(m.height * (r.band[1] - r.band[0]));
        out = await sharp(buf).extract({ left: 0, top, width: m.width, height: Math.min(hh, m.height - top) }).resize({ width: w, withoutEnlargement: true }).webp({ quality }).toBuffer();
      } else out = await sharp(buf).resize({ width: w, withoutEnlargement: true }).webp({ quality, alphaQuality: 90 }).toBuffer();
      await writeFile(new URL(name, dir), out);
      r.img = `img/${r.game || 'misc'}/${name}`;
      fetched++;
    } catch (e) { failed++; log('ảnh lỗi', src, e.message); r.img = kept; }
  }
  return { fetched, failed };
}

// Removes image files no record points to any more.
export async function pruneImages(records) {
  const used = new Set(records.map(r => r.img).filter(p => typeof p === 'string' && p.startsWith('img/')));
  let removed = 0;
  for (const g of await readdir(ROOT).catch(() => [])) {
    for (const f of await readdir(new URL(`${g}/`, ROOT)).catch(() => [])) {
      if (!used.has(`img/${g}/${f}`)) { await unlink(new URL(`${g}/${f}`, ROOT)); removed++; }
    }
  }
  return removed;
}

// Text-free crops for the calendar bars (see clean.mjs). A few new pictures per run; known results are reused.
export async function cleanImages(records, { ask = null, cache = {}, max = 30 } = {}) {
  let made = 0, none = 0, asked = 0;
  for (const r of records) {
    const src = r.imgSrc; if (!src || !sharp) continue;
    const key = createHash('sha1').update(`${src}|wide-v2`).digest('hex').slice(0, 14), boxKey = 'box:' + createHash('sha1').update(src).digest('hex').slice(0, 14);
    const dir = new URL(`${r.game || 'misc'}/`, ROOT), name = key + '.webp';
    if (await exists(new URL(name, dir))) { r.img = `img/${r.game || 'misc'}/${name}`; continue; }
    const known = cache[boxKey];
    if (known === 'none' || (!known && (!ask || asked >= max))) continue;
    if (!known) asked++;
    try {
      const { buf } = await http(src, { as: 'buf', headers: r.referer ? { Referer: r.referer } : {}, timeout: 30000 });
      // the text-free box is remembered per picture: a new crop size never asks Claude again
      const res = known ? { box: known } : await cleanRegion(sharp, buf, ask);
      if (!res) continue; // no valid answer: asked again next run
      if (res.none) { cache[boxKey] = 'none'; none++; continue; }
      cache[boxKey] = res.box;
      await mkdir(dir, { recursive: true });
      await writeFile(new URL(name, dir), await cropClean(sharp, buf, res.box, 1280));
      r.img = `img/${r.game || 'misc'}/${name}`; made++;
    } catch (e) { log('vùng không chữ lỗi', src.slice(-50), e.message); }
  }
  return { made, none, asked };
}
