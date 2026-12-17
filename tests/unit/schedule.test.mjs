import test from 'node:test';
import assert from 'node:assert/strict';
import {
  CRAWL_GAMES,
  ALLOWED_HOURS,
  TOLERANCE_MS,
  gameCrawlConfig,
  dueGames
} from '../../crawler/lib/schedule.mjs';

const H = 3600 * 1000;
const M = 60 * 1000;

test('missing prefs or crawl keys fall back to enabled=true, everyHours=24', () => {
  assert.deepEqual(gameCrawlConfig(undefined, 'gi'), { enabled: true, everyHours: 24 });
  assert.deepEqual(gameCrawlConfig({}, 'steam'), { enabled: true, everyHours: 24 });
  assert.deepEqual(gameCrawlConfig({ crawl: { gi: { enabled: false } } }, 'gi'), { enabled: false, everyHours: 24 });
  assert.deepEqual(gameCrawlConfig({ crawl: { gi: { everyHours: 999 } } }, 'gi'), { enabled: true, everyHours: 24 });
  assert.deepEqual(ALLOWED_HOURS, [12, 24, 72, 168]);
});

test('games that have never run are immediately due (when enabled)', () => {
  const now = new Date('2026-12-17T22:17:00Z');
  assert.deepEqual(dueGames({}, {}, now), CRAWL_GAMES);
  assert.deepEqual(dueGames(null, null, now), CRAWL_GAMES);
  // invalid timestamp is treated as never run
  const due = dueGames({}, { gi: 'invalid-date', hsr: '2026-12-17T20:00:00Z' }, now, { games: ['gi', 'hsr'] });
  assert.deepEqual(due, ['gi']);
});

test('due vs not due across 12h, 24h, 72h and 168h cadences', () => {
  const now = new Date('2026-12-17T22:17:00Z');
  const ago = hrs => new Date(+now - hrs * H).toISOString();
  const prefs = {
    crawl: {
      gi:    { enabled: true, everyHours: 12 },
      zzz:   { enabled: true, everyHours: 12 },
      hsr:   { enabled: true, everyHours: 24 },
      pp:    { enabled: true, everyHours: 24 },
      ww:    { enabled: true, everyHours: 72 },
      idv:   { enabled: true, everyHours: 72 },
      tft:   { enabled: true, everyHours: 168 },
      steam: { enabled: true, everyHours: 168 }
    }
  };
  const last = {
    gi: ago(12),
    zzz: ago(6),
    hsr: ago(24),
    pp: ago(12),
    ww: ago(72),
    idv: ago(48),
    tft: ago(168),
    steam: ago(120)
  };
  assert.deepEqual(dueGames(prefs, last, now), ['gi', 'hsr', 'ww', 'tft']);
});

test('cron jitter tolerance treats a ~1h early 24h game as due, while rejecting 12h or 20h', () => {
  // Yesterday 05:17 VN = 2026-12-16T22:17:00Z, but cron was delayed 1h to 06:17 VN (23:17Z)
  const lastLate = '2026-12-16T23:17:00Z';
  const todayOnTime = new Date('2026-12-17T22:17:00Z'); // 23h later (1h early)
  assert.ok(TOLERANCE_MS >= 60 * M);
  assert.deepEqual(
    dueGames({ crawl: { gi: { enabled: true, everyHours: 24 } } }, { gi: lastLate }, todayOnTime, { games: ['gi'] }),
    ['gi']
  );

  // Same 24h game checked at the 12h mid-day slot (17:17 VN = 10:17Z): ~11h later -> NOT due
  const midday = new Date('2026-12-17T10:17:00Z');
  assert.deepEqual(
    dueGames({ crawl: { gi: { enabled: true, everyHours: 24 } } }, { gi: lastLate }, midday, { games: ['gi'] }),
    []
  );

  // 20h later is still outside tolerance -> NOT due
  const twentyHours = new Date(+new Date(lastLate) + 20 * H);
  assert.deepEqual(
    dueGames({ crawl: { gi: { enabled: true, everyHours: 24 } } }, { gi: lastLate }, twentyHours, { games: ['gi'] }),
    []
  );

  // 12h game that ran 11h ago (previous cron delayed 1h) -> due; 8h ago -> not due
  const prefs12 = { crawl: { gi: { enabled: true, everyHours: 12 } } };
  assert.deepEqual(dueGames(prefs12, { gi: new Date(+todayOnTime - 11 * H).toISOString() }, todayOnTime, { games: ['gi'] }), ['gi']);
  assert.deepEqual(dueGames(prefs12, { gi: new Date(+todayOnTime - 8 * H).toISOString() }, todayOnTime, { games: ['gi'] }), []);
});

test('cron delayed 2h and 2h50m still makes next on-time slot due, while 12h game is not crawled twice in same slot', () => {
  assert.equal(TOLERANCE_MS, 3 * H);
  const todayOnTime = new Date('2026-12-17T22:17:00Z'); // 05:17 VN
  const prefs24 = { crawl: { gi: { enabled: true, everyHours: 24 } } };
  const prefs12 = { crawl: { gi: { enabled: true, everyHours: 12 } } };

  // Yesterday's 05:17 VN cron delayed 2h (ran 07:17 VN = 22h ago) -> still due today at 05:17 VN
  const delayed2h = new Date(+todayOnTime - 22 * H).toISOString();
  assert.deepEqual(dueGames(prefs24, { gi: delayed2h }, todayOnTime, { games: ['gi'] }), ['gi']);

  // Yesterday's 05:17 VN cron delayed 2h50m (ran 08:07 VN = 21h10m ago) -> still due today at 05:17 VN
  const delayed2h50m = new Date(+todayOnTime - (21 * H + 10 * M)).toISOString();
  assert.deepEqual(dueGames(prefs24, { gi: delayed2h50m }, todayOnTime, { games: ['gi'] }), ['gi']);

  // 12h game whose previous cron was delayed 2h (10h ago) or 2h50m (9h10m ago) -> still due on time
  assert.deepEqual(dueGames(prefs12, { gi: new Date(+todayOnTime - 10 * H).toISOString() }, todayOnTime, { games: ['gi'] }), ['gi']);
  assert.deepEqual(dueGames(prefs12, { gi: new Date(+todayOnTime - (9 * H + 10 * M)).toISOString() }, todayOnTime, { games: ['gi'] }), ['gi']);

  // 12h game must NOT be crawled twice in the same slot (e.g. manual run 5m, 30m, or 2h after cron)
  assert.deepEqual(dueGames(prefs12, { gi: new Date(+todayOnTime - 5 * M).toISOString() }, todayOnTime, { games: ['gi'] }), []);
  assert.deepEqual(dueGames(prefs12, { gi: new Date(+todayOnTime - 30 * M).toISOString() }, todayOnTime, { games: ['gi'] }), []);
  assert.deepEqual(dueGames(prefs12, { gi: new Date(+todayOnTime - 2 * H).toISOString() }, todayOnTime, { games: ['gi'] }), []);
});

test('disabled games are skipped even when overdue or never run', () => {
  const now = new Date('2026-12-17T22:17:00Z');
  const prefs = {
    crawl: {
      gi: { enabled: true, everyHours: 24 },
      ww: { enabled: false, everyHours: 24 },
      steam: { enabled: false, everyHours: 12 }
    }
  };
  const due = dueGames(prefs, {}, now, { games: ['gi', 'ww', 'steam'] });
  assert.deepEqual(due, ['gi']);
});

test('force=true crawls all enabled games regardless of lastGameRun, but still skips disabled games', () => {
  const now = new Date('2026-12-17T22:17:00Z');
  const justRan = new Date(+now - 30 * M).toISOString();
  const prefs = {
    crawl: {
      gi: { enabled: true, everyHours: 24 },
      hsr: { enabled: true, everyHours: 168 },
      ww: { enabled: false, everyHours: 24 }
    }
  };
  const last = { gi: justRan, hsr: justRan, ww: justRan };
  assert.deepEqual(dueGames(prefs, last, now, { force: true, games: ['gi', 'hsr', 'ww'] }), ['gi', 'hsr']);
});

test('only forces specified games even if recently run or disabled, and filters unknown keys', () => {
  const now = new Date('2026-12-17T22:17:00Z');
  const justRan = new Date(+now - 10 * M).toISOString();
  const prefs = {
    crawl: {
      gi: { enabled: true, everyHours: 24 },
      ww: { enabled: false, everyHours: 24 },
      steam: { enabled: true, everyHours: 168 }
    }
  };
  const last = { gi: justRan, ww: justRan, steam: justRan };
  assert.deepEqual(dueGames(prefs, last, now, { only: 'ww, steam, ww' }), ['ww', 'steam']);
  assert.deepEqual(dueGames(prefs, last, now, { only: ['gi', 'unknown'] }), ['gi']);
  assert.deepEqual(dueGames(prefs, last, now, { only: 'nonexistent' }), []);
  // blank only falls back to normal schedule
  assert.deepEqual(dueGames(prefs, last, now, { only: '   ', games: ['gi', 'ww', 'steam'] }), []);
});
