// Per-game crawl scheduling: decides which games are due based on prefs.crawl and state.lastGameRun.
// Pure module (no I/O) so both crawler/run.mjs and the early-exit step in crawl.yml can use it.

export const CRAWL_GAMES = ['gi', 'zzz', 'hsr', 'pp', 'ww', 'idv', 'tft', 'steam'];
export const ALLOWED_HOURS = [12, 24, 72, 168];
export const DEFAULT_CRAWL = Object.freeze({ enabled: true, everyHours: 24 });
// GitHub Actions scheduled crons can start 1-2.5+ hours late; a 3-hour tolerance (safe because the
// shortest cadence is 12h) ensures a delayed previous run doesn't cause the next on-time slot to be skipped.
export const TOLERANCE_MS = 3 * 60 * 60 * 1000;
// Re-crawl 6h after a patch start once servers finish maintenance and banners are live.
export const PATCH_POST_MAINT_MS = 6 * 60 * 60 * 1000;

export function patchStartsFromItems(items) {
  const out = {};
  if (!Array.isArray(items)) return out;
  for (const item of items) {
    if (!item || item.kind !== 'patch' || typeof item.game !== 'string' || !item.game) continue;
    if (typeof item.start !== 'string' || !Number.isFinite(Date.parse(item.start))) continue;
    (out[item.game] ||= []).push(item.start);
  }
  return out;
}

function hasCrossedPatchCheckpoint(starts, lastMs, nowMs) {
  if (!Array.isArray(starts) || !starts.length) return false;
  for (const s of starts) {
    const startMs = typeof s === 'number' ? s : Date.parse(s);
    if (!Number.isFinite(startMs)) continue;
    if (lastMs < startMs && startMs <= nowMs) return true;
    const afterMaintMs = startMs + PATCH_POST_MAINT_MS;
    if (lastMs < afterMaintMs && afterMaintMs <= nowMs) return true;
  }
  return false;
}

export function gameCrawlConfig(prefs, game) {
  const raw = prefs?.crawl?.[game];
  const enabled = raw && typeof raw.enabled === 'boolean' ? raw.enabled : DEFAULT_CRAWL.enabled;
  const everyHours = raw && ALLOWED_HOURS.includes(raw.everyHours) ? raw.everyHours : DEFAULT_CRAWL.everyHours;
  return { enabled, everyHours };
}

function parseOnly(only) {
  if (only == null) return null;
  if (Array.isArray(only)) {
    const list = only.map(s => String(s || '').trim().toLowerCase()).filter(Boolean);
    return list.length ? list : null;
  }
  const str = String(only).trim();
  if (!str) return null;
  const list = str.split(',').map(s => s.trim().toLowerCase()).filter(Boolean);
  return list.length ? list : null;
}

// Only a cron run moves the schedule clock: a manual crawl must not make the next cron runs skip.
export function isScheduledRun(env = {}) {
  return env.GITHUB_EVENT_NAME === 'schedule' && !String(env.CRAWL_FORCE || '').trim() && !String(env.CRAWL_ONLY || '').trim();
}

export function recordRun(state, games, nowIso, scheduled) {
  state.lastGameRun ||= {};
  state.lastScheduledRun ||= {};
  for (const g of games) {
    if (scheduled) state.lastScheduledRun[g] = nowIso;
    // first manual crawl: the clock stays at the last crawl before it
    else if (!state.lastScheduledRun[g] && state.lastGameRun[g]) state.lastScheduledRun[g] = state.lastGameRun[g];
    state.lastGameRun[g] = nowIso;
  }
}

// lastScheduledRun: given by cron runs only; the cadence is then counted from it, patch checkpoints from any crawl
export function dueGames(prefs, lastGameRun, now = new Date(), { force = false, only = null, games = CRAWL_GAMES, toleranceMs = TOLERANCE_MS, patchStarts = null, lastScheduledRun = null } = {}) {
  const onlyList = parseOnly(only);
  if (onlyList) {
    const valid = new Set(games);
    const seen = new Set();
    const out = [];
    for (const g of onlyList) {
      if (valid.has(g) && !seen.has(g)) { seen.add(g); out.push(g); }
    }
    return out;
  }

  const nowMs = now instanceof Date ? +now : +new Date(now);
  const lastMap = lastGameRun && typeof lastGameRun === 'object' ? lastGameRun : {};
  const patchMap = patchStarts && typeof patchStarts === 'object' ? patchStarts : null;
  const due = [];
  for (const game of games) {
    const { enabled, everyHours } = gameCrawlConfig(prefs, game);
    if (!enabled) continue;
    if (force) { due.push(game); continue; }
    const last = lastMap[game];
    if (!last) { due.push(game); continue; }
    const lastMs = Date.parse(last);
    if (!Number.isFinite(lastMs)) { due.push(game); continue; }
    const intervalMs = Math.max(0, everyHours * 36e5 - toleranceMs);
    const clockMs = Date.parse(lastScheduledRun?.[game]);
    if (nowMs - (Number.isFinite(clockMs) ? clockMs : lastMs) >= intervalMs) { due.push(game); continue; }
    if (patchMap && hasCrossedPatchCheckpoint(patchMap[game], lastMs, nowMs)) due.push(game);
  }
  return due;
}
