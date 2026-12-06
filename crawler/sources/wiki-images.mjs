// Character portraits from the game wikis (pageimages thumbnail). Used for "Nhân vật sắp ra".
import { http } from '../lib/util.mjs';

export const WIKI = { gi: 'genshin-impact.fandom.com', zzz: 'zenless-zone-zero.fandom.com', ww: 'wutheringwaves.fandom.com', idv: 'id5.fandom.com', pp: 'petit-planet.fandom.com' };

// "Anastasya (Tsaritsa)" -> "Anastasya"; "Nicole (bản SP)" -> "Nicole"; leaks without a name -> null
export const wikiName = n => /\d|★|nhân vật/i.test(n) ? null : n.replace(/\(.*?\)/g, '').replace(/\bSP\b/, '').trim() || null;

export async function findPortrait(game, name) {
  const host = WIKI[game], q = wikiName(name);
  if (!host || !q) return null;
  const os = await http(`https://${host}/api.php?action=opensearch&search=${encodeURIComponent(q)}&limit=3&namespace=0&format=json`);
  const title = (os[1] || []).find(t => t.toLowerCase() === q.toLowerCase()) || (os[1] || [])[0];
  if (!title) return null;
  const r = await http(`https://${host}/api.php?action=query&titles=${encodeURIComponent(title)}&prop=pageimages&piprop=thumbnail&pithumbsize=480&format=json`);
  const src = Object.values(r.query?.pages || {})[0]?.thumbnail?.source;
  return src ? { src, page: `https://${host}/wiki/${encodeURIComponent(title.replace(/ /g, '_'))}`, referer: `https://${host}/` } : null;
}
