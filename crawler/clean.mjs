// Text-free part of an official picture, for the calendar bars. Claude marks the largest rectangle that has no
// text, logo or number in it; the answer is checked (inside the picture, at least 35% of each side) before the
// crop is made. A picture with no such part gets no crop, and that answer is remembered so it is not asked again.
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const PROMPT = f => `Read the image file ${f}. It is an official promotional picture from a video game.
Return ONLY JSON {"left":0,"top":0,"right":0,"bottom":0}: the LARGEST rectangle of the picture that contains NO text at all (no titles, logos, letters, numbers, dates, buttons or UI labels), only artwork. Prefer a wide rectangle. Each value is a fraction 0..1 of the picture width (left, right) or height (top, bottom).
If no rectangle at least 35% wide and 35% tall is free of text, return {"none":true}. No prose.`;

export async function cleanRegion(sharp, buf, ask) {
  const dir = await mkdtemp(join(tmpdir(), 'clean-'));
  try {
    await writeFile(join(dir, 'pic.jpg'), await sharp(buf).flatten({ background: '#ffffff' }).resize({ width: 1000, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer());
    for (const model of ['claude-haiku-5-5', 'claude-sonnet-5-5']) {
      try {
        const { data } = await ask(model, PROMPT('pic.jpg'), dir);
        if (data && data.none) return { none: true, by: model };
        const [l, t, r, b] = [data.left, data.top, data.right, data.bottom].map(Number);
        if ([l, t, r, b].every(Number.isFinite) && l >= 0 && t >= 0 && r <= 1 && b <= 1 && r - l >= 0.35 && b - t >= 0.35) return { box: { l, t, r, b }, by: model };
        console.log(`vùng không chữ (${model}): câu trả lời không hợp lệ ${JSON.stringify(data)}`);
      } catch (e) { console.log(`vùng không chữ (${model}) lỗi: ${String(e.message).slice(0, 160)}`); }
    }
    return null;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function cropClean(sharp, buf, box, width = 720) {
  const { width: W, height: H } = await sharp(buf).metadata();
  const left = Math.round(box.l * W), top = Math.round(box.t * H);
  const w = Math.max(8, Math.round((box.r - box.l) * W)), h = Math.max(8, Math.round((box.b - box.t) * H));
  return sharp(buf).extract({ left, top, width: Math.min(w, W - left), height: Math.min(h, H - top) }).resize({ width, withoutEnlargement: true }).webp({ quality: 80 }).toBuffer();
}
