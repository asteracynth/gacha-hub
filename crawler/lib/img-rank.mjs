// Ranks the picture of a character in feed.upcoming (higher is better). Pure.
// wiki full art of the character > official card > wiki/drip card > ArticleCard or other > NPC picture or none.
export const RANK = { FULL: 60, OFFICIAL: 50, CARD: 40, ARTICLE: 30, OTHER: 20, NONE: 0 };

const FULL_RE = /Full[ _]Wish|Portrait|Splash|Full[ _]Sprite|Full[ _]Art|Full[ _]Body|Character[ _]Art/i;

export function imageRank(rec) {
  const file = String(rec?.imgFile || '');
  const src = String(rec?.imgSrc || '');
  if (!src) return RANK.NONE;
  if (/^nanoka-/i.test(file)) return RANK.OFFICIAL;
  if (/NPC[_ ]/i.test(file) || /NPC[_ ]/i.test(src)) return RANK.NONE;
  if (!file) return RANK.OTHER; // lead picture of the character's own page
  if (file === 'OfficialCard') return RANK.OFFICIAL;
  if (FULL_RE.test(file)) return RANK.FULL;
  if (/ArticleCard/.test(file)) return RANK.ARTICLE;
  if (/Card/i.test(file)) return RANK.CARD;
  return RANK.OTHER;
}

// A stored picture that needs no more looking up: official card, full art, nanoka.
export function isFinalImage(rec) {
  return imageRank(rec) >= RANK.OFFICIAL;
}

// 'inc' when the incoming picture is better than the current one (or the current one has none); otherwise 'prev'.
// Never replaces by an equal or worse picture.
export function betterImage(prev = {}, inc = {}) {
  if (!inc?.imgSrc) return 'prev';
  if (!prev?.imgSrc) return 'inc';
  return imageRank(inc) > imageRank(prev) ? 'inc' : 'prev';
}
