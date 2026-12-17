// Fills `aliases` / `npcBefore` on upcoming entries that come from leak/datamine sources, using a wiki lookup.
// Cached in state (hits stay, misses are retried after ttlDays); capped per game per run; lookup errors are ignored.
import { normChar, parseLeakVariantBase } from './merge.mjs';

export async function enrichAliases(list, cache, lookup, { due = null, now = new Date(), maxPerGame = 4, ttlDays = 7 } = {}) {
  const nowMs = +now;
  const used = new Map();
  let found = 0;
  for (const u of (Array.isArray(list) ? list : [])) {
    if (!u || !u.game || !u.name) continue;
    if (due && !due.has(u.game)) continue;
    if (u.status === 'official' || u.src === 'official' || u.src === 'wiki') continue;
    if (Array.isArray(u.aliases) && u.aliases.length) continue;
    if (u.npcBefore || parseLeakVariantBase(u.name)) continue; // "X SP" is handled by the variant rule, not by a lookup of "X"
    const key = `${u.game}:${normChar(u.name)}`;
    let rec = cache[key];
    const fresh = rec && (rec.alias || nowMs - Date.parse(rec.at || 0) < ttlDays * 864e5);
    if (!fresh) {
      const n = used.get(u.game) || 0;
      if (n >= maxPerGame) continue;
      used.set(u.game, n + 1);
      let r = null;
      try { r = await lookup(u.game, u.name); } catch { continue; } // error: do not cache, retry next run
      rec = { at: now.toISOString(), alias: r?.alias || null, npcBefore: !!r?.npcBefore };
      cache[key] = rec;
    }
    if (rec.alias) {
      u.aliases = [rec.alias];
      if (rec.npcBefore) u.npcBefore = true;
      found++;
    }
  }
  return found;
}
