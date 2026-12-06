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

export async function faceCrop(sharp, buf, size = 480) {
  const { width: W, height: H } = await sharp(buf).metadata();
  let f = null;
  try { f = await findFace(sharp, buf); } catch (e) { console.log('dò mặt lỗi:', e.message); }
  let S, cx, top;
  if (f) { S = Math.min(W, H, f.w * W * 2.6); cx = (f.x + f.w / 2) * W; top = (f.y + f.h / 2) * H - S * 0.42; }
  else { S = Math.min(W, H) * 0.72; cx = W / 2; top = H * 0.06; }
  const left = Math.round(Math.max(0, Math.min(W - S, cx - S / 2)));
  top = Math.round(Math.max(0, Math.min(H - S, top)));
  const out = await sharp(buf).extract({ left, top, width: Math.round(S), height: Math.round(S) }).resize(size, size).webp({ quality: 84, alphaQuality: 90 }).toBuffer();
  return { out, face: !!f };
}
