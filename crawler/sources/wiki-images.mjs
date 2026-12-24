// Character art from the game wikis. Prefers splash / full-body art (often a transparent PNG)
// over drip-marketing cards, which carry text and a busy background.
import { http } from '../lib/util.mjs';

export const WIKI = { gi: 'genshin-impact.fandom.com', zzz: 'zenless-zone-zero.fandom.com', hsr: 'honkai-star-rail.fandom.com', ww: 'wutheringwaves.fandom.com', pp: 'petit-planet.fandom.com' };
export const PORTRAIT_VERSION = 4;

// "Anastasya (Tsaritsa)" -> "Anastasya"; "Nicole (bản SP)" -> "Nicole"; leaks without a name -> null
export const wikiName = n => /\d|nhân vật/i.test(n) ? null : n.replace(/\(.*?\)/g, '').replace(/\bSP\b/, '').trim() || null;

// thumbnails need a clear face: full-body sprites and portraits first, drip cards next, scenic splash art last
const GOOD = [
  [/Full[ _]Wish|Wish\.(png|webp|jpg)$|Full[ _]Sprite|Portrait|Full[ _]Body|Character[ _]Art/i, 60],
  [/Card/i, 40],
  [/Splash|Full[ _]Art/i, 30]
];
const BAD = /Icon|Side|Namecard|Sticker|Emoji|Emote|Chibi|Profile|Item|Ascension|Constellation|Talent|Birthday|Shop|Avatar|Teaser|Story|Event|Wallpaper|Banner|Weapon|Skill|Gacha_Splash_Weapon|Mini|Thumb|Map|Quest|Achievement|Signature|Voice|Sign|Card_Back/i;

async function bestImage(host, title, nameToken, fetchJson) {
  const r = await fetchJson(`https://${host}/api.php?action=query&titles=${encodeURIComponent(title)}&prop=images&imlimit=200&format=json`);
  const files = (Object.values(r.query?.pages || {})[0]?.images || []).map(i => i.title);
  const scored = files
    .filter(f => f.toLowerCase().includes(nameToken.toLowerCase()) && !BAD.test(f) && /\.(png|webp|jpe?g)$/i.test(f))
    .map(f => ({ f, s: GOOD.reduce((a, [re, w]) => a + (re.test(f) ? w : 0), 0) + (/\.png$/i.test(f) ? 5 : 0) }))
    .filter(x => x.s > 0)
    .sort((a, b) => b.s - a.s);
  return scored[0]?.f || null;
}

async function fileUrl(host, file, width, fetchJson) {
  const r = await fetchJson(`https://${host}/api.php?action=query&titles=${encodeURIComponent(file)}&prop=imageinfo&iiprop=url|size&iiurlwidth=${width}&format=json`);
  const ii = Object.values(r.query?.pages || {})[0]?.imageinfo?.[0];
  return ii ? (ii.thumburl || ii.url) : null;
}

// The wiki page of the character: a title equal to the name, else a title that starts with the name as a whole word.
// Any other hit (a different character that the search happens to return, e.g. "Jincui" for "Qingping") is not used.
export function pickWikiTitle(titles, name) {
  const q = String(name || '').trim().toLowerCase();
  const list = (Array.isArray(titles) ? titles : []).map(t => String(t || ''));
  if (!q) return null;
  const eq = list.find(t => t.trim().toLowerCase() === q);
  if (eq) return eq;
  const esc = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const starts = new RegExp(`^${esc}(?![\\p{L}\\p{N}])`, 'iu');
  return list.find(t => starts.test(t.trim())) || null;
}

export async function findPortrait(game, name, { width = 900, fetchJson = http } = {}) {
  const host = WIKI[game], q = wikiName(name);
  if (!host || !q) return null;
  const os = await fetchJson(`https://${host}/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=3&namespace=0&format=json`);
  const title = pickWikiTitle(os?.[1], q);
  if (!title) return null;
  const file = await bestImage(host, title, q.split(/[\s:]/)[0], fetchJson);
  let src = file ? await fileUrl(host, file, width, fetchJson) : null;
  if (!src) { // fall back to the page's lead image
    const r = await fetchJson(`https://${host}/api.php?action=query&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=thumbnail&pithumbsize=${width}&format=json`);
    src = Object.values(r.query?.pages || {})[0]?.thumbnail?.source || null;
  }
  return src ? { src, file, page: `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, referer: `https://${host}/` } : null;
}

// A datamine/leak codename is often a different name from the wiki page of the same person
// (nanoka "Pingmo" = wiki "Madame Ping", a long-standing NPC). Rule: a full-text phrase search of the exact
// name must hit EXACTLY ONE wiki page whose title differs from the name; that title becomes an alias.
// A page in Category:NPCs means the person existed before becoming playable (`npcBefore`).
// One search (+1 category call on a hit) per name; the caller caches the result.
// Returns null for a clean miss; THROWS on a network/API error so the caller does not cache it as "not found".
// Guards: main-namespace non-subpage titles only, never an already-playable character page (a name merely
// mentioned in another character's lore/voice-over must not become an alias).
export async function findWikiAlias(game, name, { fetchJson = http } = {}) {
  const host = WIKI[game], q = wikiName(name);
  if (!host || !q || q.length < 4) return null;
  {
    const r = await fetchJson(`https://${host}/api.php?action=query&list=search&srsearch=${encodeURIComponent(`"${q}"`)}&srwhat=text&srlimit=3&srnamespace=0&format=json`);
    const hits = r?.query?.search || [];
    if (hits.length !== 1) return null;
    const title = String(hits[0].title || '').trim();
    const norm = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, '');
    if (!title || norm(title) === norm(q) || /\/|^(?:List of|Category:|Template:)/i.test(title)) return null;
    const c = await fetchJson(`https://${host}/api.php?action=query&titles=${encodeURIComponent(title)}&prop=categories&cllimit=100&format=json`);
    const cats = (Object.values(c?.query?.pages || {})[0]?.categories || []).map(x => String(x.title || ''));
    if (cats.some(t => /^Category:(?:Playable Characters|Playable Agents|Playable Resonators)$/i.test(t))) return null;
    if (!cats.some(t => /^Category:(?:Characters|Agents|Resonators|NPCs)$/i.test(t))) return null;
    const npcBefore = cats.some(t => /^Category:(?:NPCs|Open-World NPCs)$/i.test(t));
    return { alias: title, npcBefore, page: `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}` };
  }
}
