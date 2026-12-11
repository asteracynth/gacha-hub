// Character art from the game wikis. Prefers splash / full-body art (often a transparent PNG)
// over drip-marketing cards, which carry text and a busy background.
import { http } from '../lib/util.mjs';

export const WIKI = { gi: 'genshin-impact.fandom.com', zzz: 'zenless-zone-zero.fandom.com', hsr: 'honkai-star-rail.fandom.com', ww: 'wutheringwaves.fandom.com', pp: 'petit-planet.fandom.com' };
export const PORTRAIT_VERSION = 3;

// "Anastasya (Tsaritsa)" -> "Anastasya"; "Nicole (bản SP)" -> "Nicole"; leaks without a name -> null
export const wikiName = n => /\d|nhân vật/i.test(n) ? null : n.replace(/\(.*?\)/g, '').replace(/\bSP\b/, '').trim() || null;

// thumbnails need a clear face: full-body sprites and portraits first, drip cards next, scenic splash art last
const GOOD = [
  [/Full[ _]Wish|Wish\.(png|webp|jpg)$|Full[ _]Sprite|Portrait|Full[ _]Body|Character[ _]Art/i, 60],
  [/Card/i, 40],
  [/Splash|Full[ _]Art/i, 30]
];
const BAD = /Icon|Side|Namecard|Sticker|Emoji|Emote|Chibi|Profile|Item|Ascension|Constellation|Talent|Birthday|Shop|Avatar|Teaser|Story|Event|Wallpaper|Banner|Weapon|Skill|Gacha_Splash_Weapon|Mini|Thumb|Map|Quest|Achievement|Signature|Voice|Sign|Card_Back/i;

async function bestImage(host, title, nameToken) {
  const r = await http(`https://${host}/api.php?action=query&titles=${encodeURIComponent(title)}&prop=images&imlimit=200&format=json`);
  const files = (Object.values(r.query?.pages || {})[0]?.images || []).map(i => i.title);
  const scored = files
    .filter(f => f.toLowerCase().includes(nameToken.toLowerCase()) && !BAD.test(f) && /\.(png|webp|jpe?g)$/i.test(f))
    .map(f => ({ f, s: GOOD.reduce((a, [re, w]) => a + (re.test(f) ? w : 0), 0) + (/\.png$/i.test(f) ? 5 : 0) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s);
  return scored[0]?.f || null;
}

async function fileUrl(host, file, width) {
  const r = await http(`https://${host}/api.php?action=query&titles=${encodeURIComponent(file)}&prop=imageinfo&iiprop=url|size&iiurlwidth=${width}&format=json`);
  const ii = Object.values(r.query?.pages || {})[0]?.imageinfo?.[0];
  return ii ? (ii.thumburl || ii.url) : null;
}

export async function findPortrait(game, name, { width = 900 } = {}) {
  const host = WIKI[game], q = wikiName(name);
  if (!host || !q) return null;
  const os = await http(`https://${host}/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=3&namespace=0&format=json`);
  const title = (os[1] || []).find(t => t.toLowerCase() === q.toLowerCase()) || (os[1] || [])[0];
  if (!title) return null;
  const file = await bestImage(host, title, q.split(/[\s:]/)[0]);
  let src = file ? await fileUrl(host, file, width) : null;
  if (!src) { // fall back to the page's lead image
    const r = await http(`https://${host}/api.php?action=query&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=thumbnail&pithumbsize=${width}&format=json`);
    src = Object.values(r.query?.pages || {})[0]?.thumbnail?.source || null;
  }
  return src ? { src, file, page: `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, referer: `https://${host}/` } : null;
}

// Star Rail Light Cone: the wiki keeps a text-free picture as "Light Cone <name> Artwork.png"
export async function findLightCone(game, name, { width = 480 } = {}) {
  const host = WIKI[game]; if (!host || !name) return null;
  const os = await http(`https://${host}/api.php?action=opensearch&search=${encodeURIComponent(name)}&limit=3&namespace=0&format=json`);
  const norm = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, '');
  const title = (os[1] || []).find(t => norm(t) === norm(name)) || (os[1] || [])[0];
  if (!title) return null;
  for (const file of [`File:Light Cone ${title} Artwork.png`, `File:Light Cone ${title}.png`]) {
    const src = await fileUrl(host, file, width);
    if (src) return { src, file, referer: `https://${host}/` };
  }
  return null;
}
