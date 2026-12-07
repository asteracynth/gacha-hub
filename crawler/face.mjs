// Face-centred square crops for character thumbnails.
// Anime face detector: lbpcascade_animeface (MIT, nagadomi) on OpenCV.js. When no plausible face is
// found, the crop takes the upper middle of the picture, where the head usually is.
import { readFile } from 'node:fs/promises';

let clf = null, cv = null;
async function init() {
  if (clf) return clf;
  let m = (await import('@techstark/opencv-js')).default;
  if (m instanceof Promise) m = await m; else if (!m.Mat) await new Promise(r => { m.onRuntimeInitialized = r; });
  cv = m;
  cv.FS_createDataFile('/', 'animeface.xml', await readFile(new URL('./vendor/lbpcascade_animeface.xml', import.meta.url)), true, false, false);
  clf = new cv.CascadeClassifier();
  clf.load('animeface.xml');
  return clf;
}

export async function findFace(sharp, buf) {
  await init();
  const { data, info } = await sharp(buf).flatten({ background: '#ffffff' }).resize({ width: 1100, withoutEnlargement: true }).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
  const m = new cv.Mat(info.height, info.width, cv.CV_8UC4); m.data.set(data);
  const g = new cv.Mat(); cv.cvtColor(m, g, cv.COLOR_RGBA2GRAY); cv.equalizeHist(g, g);
  const rv = new cv.RectVector(), min = Math.max(20, Math.round(info.width * 0.025));
  clf.detectMultiScale(g, rv, 1.05, 3, 0, new cv.Size(min, min));
  const faces = [];
  for (let i = 0; i < rv.size(); i++) { const f = rv.get(i); faces.push({ x: f.x / info.width, y: f.y / info.height, w: f.width / info.width, h: f.height / info.height }); }
  m.delete(); g.delete(); rv.delete();
  // plausible: in the upper 60% of the picture and between 6% and 45% of its width; the largest wins
  return faces.filter(f => f.y + f.h / 2 < 0.6 && f.w > 0.06 && f.w < 0.45).sort((a, b) => b.w - a.w)[0] || null;
}

// Claude locates the face (more reliable than the cascade on busy art). A bounding box is asked for,
// not a centre: boxes are measured far more accurately by the model. The answer is validated.
const FACE_PROMPT = f => `Read the image file ${f}. It shows an anime game character. Return ONLY JSON {"left":0,"top":0,"right":0,"bottom":0}: the tight bounding box of the main character's FACE (from the hairline on the forehead down to the chin, and from the left edge to the right edge of the face; not the hair, hat or body). Each number is a fraction between 0 and 1 of the image width (left, right) or of the image height (top, bottom). No prose.`;
async function aiFace(sharp, buf, ask) {
  const { mkdtemp, writeFile, rm } = await import('node:fs/promises'), { tmpdir } = await import('node:os'), { join } = await import('node:path');
  const dir = await mkdtemp(join(tmpdir(), 'face-'));
  try {
    const meta = await sharp(buf).metadata();
    // a tall card (standing figure): the head is in the top part, so the model looks at that part only,
    // enlarged. Positions are measured much better on a near-square picture than on a very long one.
    const rh = meta.height / meta.width > 1.4 ? Math.round(meta.width * 1.15) : meta.height;
    const view = await sharp(buf).flatten({ background: '#ffffff' }).extract({ left: 0, top: 0, width: meta.width, height: rh }).resize({ width: 900, withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
    await writeFile(join(dir, 'face.jpg'), view);
    const asp = rh / meta.width;
    for (const model of ['claude-haiku-5-5', 'claude-sonnet-5-5']) {
      try {
        const { data } = await ask(model, FACE_PROMPT('face.jpg'), dir);
        const [l, t, r, b] = [data.left, data.top, data.right, data.bottom].map(Number);
        const w = r - l, h = b - t, ratio = (h * asp) / w; // face height / width in pixels
        if ([l, t, r, b].every(Number.isFinite) && l >= 0 && t >= 0 && r <= 1 && b <= 1 && w > 0.03 && w < 0.6 && ratio > 0.6 && ratio < 2.2)
          return { x: l, y: (t * rh) / meta.height, w, h: (h * rh) / meta.height, ai: model }; // back to the whole picture
        console.log(`mặt (${model}): câu trả lời không hợp lệ ${JSON.stringify(data)}`);
      } catch (e) { console.log(`mặt (${model}) lỗi: ${String(e.message).slice(0, 160)}`); }
    }
    return null;
  } finally { await rm(dir, { recursive: true, force: true }); }
}

export async function faceCrop(sharp, buf, size = 480, ask = null) {
  const { width: W, height: H } = await sharp(buf).metadata();
  let f = null;
  if (ask) f = await aiFace(sharp, buf, ask).catch(() => null);
  if (!f) try { f = await findFace(sharp, buf); } catch (e) { console.log('dò mặt lỗi:', e.message); }
  let S, cx, top;
  // head and shoulders: about three face widths, face a little above the middle
  if (f) { S = Math.min(W, H, Math.max(f.w * W * 3, Math.min(W, H) * 0.3)); cx = (f.x + f.w / 2) * W; top = (f.y + f.h / 2) * H - S * 0.42; }
  // no face found: the head of a standing figure sits near the top; a tall card shows it higher still
  else { S = Math.min(W, H) * 0.72; cx = W / 2; top = H > W * 1.25 ? H * 0.02 : H * 0.06; }
  const left = Math.round(Math.max(0, Math.min(W - S, cx - S / 2)));
  top = Math.round(Math.max(0, Math.min(H - S, top)));
  const out = await sharp(buf).extract({ left, top, width: Math.round(S), height: Math.round(S) }).resize(size, size).webp({ quality: 84, alphaQuality: 90 }).toBuffer();
  return { out, face: !!f, by: f ? (f.ai || 'cascade') : 'none' };
}
