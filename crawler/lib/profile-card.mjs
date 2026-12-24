// Official character profile card inside a HoYoLAB reveal post, e.g.
//   "◆ Name: Pingmo" / "◆ Title: Moonlight Reflects the Heart" / "◆ Vision: Hydro" / "◆ Constellation: Vas Ambrosiae"
// (Vietnamese: "◆ Tên:", "◆ Danh Hiệu:", "◆ Vision: Thủy", "◆ Cung Mệnh:"). Bullets are optional.
// Pure helpers. The caller validates the name (upcoming.mjs isValidCharacterName).

const BULLET = '(?:[◆◇•●▪▸►\\-*]\\s*)?';
const line = label => new RegExp(`^[ \\t]*${BULLET}(?:${label})[ \\t]*[:：][ \\t]*(.+?)[ \\t\\r]*$`, 'im');
const NAME_RE = line('Name|Tên');
const VISION_RE = line('Vision|Thị Giác');
const CONSTELLATION_RE = /^[ \t]*(?:[◆◇•●▪▸►\-*]\s*)?(?:Constellation|Cung Mệnh)[ \t]*[:：]/im;

export const ELEMENTS = {
  pyro: 'Pyro', hydro: 'Hydro', anemo: 'Anemo', electro: 'Electro', dendro: 'Dendro', cryo: 'Cryo', geo: 'Geo',
  'hỏa': 'Pyro', 'thủy': 'Hydro', 'phong': 'Anemo', 'lôi': 'Electro', 'thảo': 'Dendro', 'băng': 'Cryo', 'nham': 'Geo'
};

const clean = s => String(s || '').replace(/\s+/g, ' ').replace(/[\s.,;!]+$/, '').trim();

// { name, element? } when the text carries a profile card: a Name line AND a Vision or Constellation line; otherwise null
export function parseProfileCard(text) {
  const s = String(text || '');
  if (!s) return null;
  // several cards in one post: whose element and picture is it? leave it to the other rules
  if ((s.match(new RegExp(NAME_RE.source, 'gim')) || []).length > 1) return null;
  const name = clean((s.match(NAME_RE) || [])[1]);
  // the Vision line counts only with a known element ("Vision: none" in an event post does not)
  const vision = clean((s.match(VISION_RE) || [])[1]);
  const element = vision ? ELEMENTS[vision.split(/[\s(（,]/)[0].toLowerCase()] : undefined;
  if (!name || !(element || CONSTELLATION_RE.test(s))) return null;
  return element ? { name, element } : { name };
}

// The near-square picture of a post (the character card): ratio 0.8-1.25 and at least 900 px wide; the widest one wins.
export function pickCardImage(images) {
  const ok = (Array.isArray(images) ? images : [])
    .filter(i => i && /^https:\/\//.test(String(i.url || '')))
    .filter(i => { const w = +i.width, h = +i.height; return w >= 900 && h > 0 && w / h >= 0.8 && w / h <= 1.25; })
    .sort((a, b) => +b.width - +a.width);
  return ok[0] ? String(ok[0].url).trim() : null;
}
