import test from 'node:test';
import assert from 'node:assert/strict';
import { dueGames, isScheduledRun, recordRun, patchStartsFromItems } from '../../crawler/lib/schedule.mjs';
import { extractPictures } from '../../crawler/ai/extract.mjs';
import { askJson, setAiBudget } from '../../crawler/ai/claude.mjs';
import { gatherCodes, mergeCodes, mergeItems, carry, extendSeasonPatch, estimateUpcomingDates, stampAnnounced, mergeUpcoming, ITEM_MISS_LIMIT } from '../../crawler/merge.mjs';
import { applyAiEvents } from '../../crawler/ai/apply.mjs';
import { crawlWikiCodes } from '../../crawler/sources/wiki-codes.mjs';
import { rememberReleased, filterReleasedUpcoming, upcomingFromArticles } from '../../crawler/sources/upcoming.mjs';
import { isPaidEvent } from '../../crawler/sources/hoyo-ann.mjs';

const H = 36e5, D = 864e5;

// ---- 1. schedule: a week of cron slots started 4-7 h late ----
function week({ everyHours = 24, manualAt = null, delays = [4, 7, 5, 6, 4.5, 6.5, 7, 4] } = {}) {
  const prefs = { crawl: { gi: { enabled: true, everyHours } } };
  const state = { lastGameRun: {}, lastScheduledRun: {} };
  const events = [];
  const first = Date.parse('2026-12-01T22:17:00Z'); // 05:17 VN
  for (let k = 0; k < 40; k++) events.push({ t: first + k * 12 * H + delays[k % delays.length] * H, scheduled: true });
  if (manualAt) events.push({ t: Date.parse(manualAt), scheduled: false });
  events.sort((a, b) => a.t - b.t);
  const runs = [];
  for (const e of events) {
    if (e.scheduled && !dueGames(prefs, state.lastGameRun, new Date(e.t), { games: ['gi'], lastScheduledRun: state.lastScheduledRun }).length) continue;
    recordRun(state, ['gi'], new Date(e.t).toISOString(), e.scheduled);
    runs.push({ ...e });
  }
  const gaps = runs.slice(1).map((r, i) => (r.t - runs[i].t) / H);
  return { runs, gaps, scheduled: runs.filter(r => r.scheduled) };
}

test('schedule: a normal week crawls a 24h game once a day, never more than 27h apart', () => {
  for (const delays of [[4, 7], [7, 4], [4, 4], [7, 7], [4, 5.5, 7, 6]]) {
    const { gaps } = week({ delays });
    assert.ok(Math.max(...gaps) <= 27, `max ${Math.max(...gaps)}`);
    assert.ok(Math.min(...gaps) >= 21, `min ${Math.min(...gaps)}`);
  }
});

test('schedule: a manual crawl at any hour does not push the next scheduled one away', () => {
  const normal = week().scheduled.map(r => r.t);
  for (let h = 0; h < 24; h++) {
    const w = week({ manualAt: `2026-12-05T${String(h).padStart(2, '0')}:41:00Z` });
    assert.deepEqual(w.scheduled.map(r => r.t), normal, `manual at ${h}h`);
    assert.ok(Math.max(...w.gaps) <= 27);
  }
});

test('schedule: the first manual crawl seeds lastScheduledRun; 12h, 72h and 168h keep their cadence', () => {
  const state = { lastGameRun: { gi: '2026-12-23T02:00:00.000Z' } };
  recordRun(state, ['gi'], '2026-12-24T07:41:00.000Z', false);
  assert.equal(state.lastScheduledRun.gi, '2026-12-23T02:00:00.000Z');
  assert.equal(state.lastGameRun.gi, '2026-12-24T07:41:00.000Z');
  for (const [everyHours, lo, hi] of [[12, 9, 15], [72, 69, 75], [168, 165, 171]]) {
    const { gaps } = week({ everyHours });
    for (const g of gaps) assert.ok(g >= lo && g <= hi, `${everyHours}: ${g}`);
  }
});

test('schedule: patch checkpoints look at the last crawl of any kind; only cron runs count as scheduled', () => {
  const patchStarts = patchStartsFromItems([{ game: 'gi', kind: 'patch', start: '2026-12-23T05:00:00+07:00' }]);
  const opts = { games: ['gi'], patchStarts, lastScheduledRun: { gi: '2026-12-22T17:00:00Z' } };
  assert.deepEqual(dueGames({}, { gi: '2026-12-22T17:30:00Z' }, new Date('2026-12-23T02:00:00Z'), opts), ['gi']);
  assert.deepEqual(dueGames({}, { gi: '2026-12-23T04:30:00Z' }, new Date('2026-12-23T05:00:00Z'), opts), []);
  assert.equal(isScheduledRun({ GITHUB_EVENT_NAME: 'schedule' }), true);
  assert.equal(isScheduledRun({ GITHUB_EVENT_NAME: 'workflow_dispatch' }), false);
  assert.equal(isScheduledRun({ GITHUB_EVENT_NAME: 'schedule', CRAWL_ONLY: 'gi' }), false);
  assert.equal(isScheduledRun({}), false);
});

// ---- 2. AI cache ----
const PIC = { key: 'k', title: 't', urls: ['u'], ctx: { anchor: new Date('2026-12-20'), window: null }, sharp: null, prepare: async () => ({ dir: null, files: [] }) };

test('AI: an infrastructure failure is not cached, a bad answer from the model is', async () => {
  const cache = {};
  await extractPictures({ ...PIC, cache, ask: async () => { throw new Error('spawn claude ENOENT'); } });
  assert.deepEqual(cache, {});
  await extractPictures({ ...PIC, cache, ask: async () => ({ data: { events: [] } }) });
  assert.equal(cache.k.ok, false);
  const cache2 = {};
  await extractPictures({ ...PIC, cache: cache2, ask: async () => { throw Object.assign(new Error('model không trả JSON'), { answered: true }); } });
  assert.equal(cache2.k.ok, false);
});

test('AI: askJson marks real answers only', async () => {
  const run = out => askJson('m', 'p', '.', { exec: async () => ({ stdout: out }) });
  await assert.rejects(run(JSON.stringify({ result: 'no json here' })), e => e.answered === true);
  await assert.rejects(run(JSON.stringify({ is_error: true, subtype: 'success', result: 'Claude usage limit reached' })), e => !e.answered);
  await assert.rejects(run(JSON.stringify({ is_error: true, subtype: 'error_max_turns' })), e => e.answered === true);
  await assert.rejects(run('garbage'), e => !e.answered);
});

test('AI: all calls share one time budget', async () => {
  const timeouts = [];
  const exec = async (c, a, o) => { timeouts.push(o.timeout); return { stdout: JSON.stringify({ result: '{}' }) }; };
  try {
    setAiBudget(100e3);
    await askJson('m', 'p', '.', { exec });
    assert.ok(timeouts[0] <= 100e3);
    setAiBudget(1000);
    await assert.rejects(askJson('m', 'p', '.', { exec }), e => !e.answered && /thời gian/.test(e.message));
    assert.equal(timeouts.length, 1);
  } finally { setAiBudget(Infinity); }
});

// ---- 3. codes ----
const c = (code, extra = {}) => ({ game: 'gi', code, reward: 'x', expires: null, ...extra });
const NOW = new Date('2026-12-25T00:00:00Z');
const step = (old, wiki, hoyo, now = NOW) => mergeCodes(old, { gi: { ok: true, ...gatherCodes([{ source: 'wiki', ...wiki }, { source: 'hoyo-codes', ...hoyo }]) } }, now);

test('codes: codes of a failed source are kept with their addedAt; a healthy source can drop its own', () => {
  const first = step([], { healthy: true, codes: [c('W'), c('BOTH')] }, { healthy: true, codes: [c('BOTH'), c('H')] }, new Date('2026-12-01T00:00:00Z'));
  const down = step(first, { healthy: false, codes: [] }, { healthy: true, codes: [c('BOTH')] });
  assert.deepEqual(down.map(x => x.code).sort(), ['BOTH', 'W']); // H dropped by its healthy source
  assert.equal(down.find(x => x.code === 'W').addedAt, '2026-12-01T00:00:00.000Z');
  // BOTH is also listed by the healthy source, so its dropping it counts; W is only the wiki's
  const down2 = step(down, { healthy: false, codes: [] }, { healthy: true, codes: [] });
  assert.deepEqual(down2.map(x => x.code), ['W']);
  const back = step(down2, { healthy: true, codes: [c('W')] }, { healthy: true, codes: [] });
  assert.deepEqual(back.map(x => x.code), ['W']);
  assert.equal(back[0].missingSince, undefined);
  // not kept for ever
  assert.deepEqual(step(down, { healthy: false, codes: [] }, { healthy: true, codes: [] }, new Date('2027-02-01T00:00:00Z')), []);
});

test('codes: stored codes without a source list are read from src; a wiki with 0 rows warns', async () => {
  const old = [c('LEG', { src: 'wiki', addedAt: 'a' }), c('LEG2', { src: 'community', addedAt: 'b' })];
  assert.deepEqual(step(old, { healthy: false, codes: [] }, { healthy: true, codes: [] }).map(x => x.code), ['LEG']);
  const r = await crawlWikiCodes('hsr', { fetchJson: async () => ({ parse: { wikitext: { '*': '== Active Codes ==\nnothing' } } }), now: +NOW });
  assert.match(r.warn, /0 dòng/);
});

// ---- 4. partial answers ----
const item = (id, extra = {}) => ({ id, game: 'gi', kind: 'event', title: id, start: '2026-12-20T10:00:00+07:00', end: '2027-01-20T10:00:00+07:00', src: 'official', ...extra });
const other = item('gi-ann-1', { title: 'Another thing entirely' });
const run = (old, extra = {}, fresh = [other]) => mergeItems(old, { gi: { ok: true, items: fresh, ...extra } }, NOW);

test('items: an unexpired item leaves only after several successful crawls without it', () => {
  let feed = [item('gi-ann-2', { title: 'Lantern Rite' })];
  for (let k = 1; k < ITEM_MISS_LIMIT; k++) {
    feed = run(feed);
    assert.equal(feed.find(i => i.id === 'gi-ann-2').missed, k);
  }
  assert.ok(!run(feed).some(i => i.id === 'gi-ann-2'));
  // failed crawls do not count; coming back resets
  assert.equal(mergeItems(feed, { gi: { ok: false, items: [] } }, NOW).find(i => i.id === 'gi-ann-2').missed, ITEM_MISS_LIMIT - 1);
  assert.equal(run(feed, {}, [item('gi-ann-2', { title: 'Lantern Rite' })]).find(i => i.id === 'gi-ann-2').missed, undefined);
});

test('items: replaced, corrected and expired records leave at once', () => {
  // the notice was read again and no longer yields this record
  assert.ok(!run([item('gi-ann-2-wrong-name', { title: 'Wrong' })], { read: new Set(['gi-ann-2']) }).some(i => /wrong/.test(i.id)));
  // replaced by a better record
  assert.equal(run([item('gi-post-9', { title: 'Lantern Rite' })], {}, [item('gi-ann-3', { title: 'Lantern Rite' })]).length, 1);
  assert.ok(!run([item('gi-ann-2', { title: 'Done', end: '2026-12-24T10:00:00+07:00' })]).some(i => i.id === 'gi-ann-2'));
});

test('items: a source that warned (partial answer) does not count a miss', () => {
  const out = run([item('gi-ann-2', { title: 'Lantern Rite' })], { partial: true });
  assert.equal(out.find(i => i.id === 'gi-ann-2').missed, undefined);
});

// ---- 5. Petit Planet season ----
const pp = (id, extra) => ({ id, game: 'pp', kind: 'event', src: 'official', start: '2026-12-11T09:00:00+07:00', end: '2027-02-22T02:59:00+07:00', title: id, ...extra });
const launch = () => pp('pp-launch', { kind: 'patch', title: 'Ra mắt toàn cầu – Mùa 1 Season of Snowfall', start: '2026-12-04T00:00:00+07:00', end: '2027-01-05T00:00:00+07:00' });

test('pp: the season runs as long as the official events that carry its name', () => {
  const items = [launch(), pp('a', { titleEn: 'Season of Snowfall: A Leisurely Winter Day' }), pp('b', { titleEn: 'Unrelated', end: '2027-02-24T02:59:00+07:00' }), pp('c', { titleEn: 'Season of Snowfall fan', src: 'community', end: '2027-03-01T00:00:00+07:00' })];
  extendSeasonPatch(items);
  assert.equal(items[0].end, '2027-02-22T02:59:00+07:00');
  assert.equal(items[0].approxEnd, true);
  extendSeasonPatch(items.slice(0, 1));
  assert.equal(items[0].end, '2027-02-22T02:59:00+07:00');
});

// ---- 6. released characters are remembered ----
test('upcoming: a released character stays released after its banner left the feed', () => {
  const banner = { game: 'gi', kind: 'banner', src: 'official', featured: ['Nefer'], start: '2026-12-01T10:00:00+07:00', end: '2026-12-20T10:00:00+07:00' };
  const stored = rememberReleased(null, { items: [banner], now: NOW });
  const later = rememberReleased(stored, { items: [], now: NOW });
  assert.deepEqual(filterReleasedUpcoming([{ game: 'gi', name: 'Nefer' }], { released: later, now: NOW }), []);
  assert.equal(rememberReleased({ gi: Array.from({ length: 900 }, (_, i) => `n${i}`) }, { items: [banner], now: NOW }).gi.length, 600);
});

// ---- 7. battle passes ----
test('rewards: a battle pass never keeps a free or paid-currency reward from before', () => {
  assert.equal(isPaidEvent('Version 4.0 "Pioneer Podcast" Update'), true);
  const n = { id: 'hsr-ann-1491', paid: true, free: false, src: 'official' };
  carry(n, { reward: 'Stellar Jade ×680, Oneiric Shard ×750', free: true });
  assert.equal(n.reward, undefined);
  assert.equal(n.free, false);
  const m = { id: 'x' };
  carry(m, { reward: 'Stellar Jade ×200, Oneiric Shard ×750', free: true });
  assert.equal(m.reward, undefined);
  const items = [{ id: 'hsr-ann-1491', game: 'hsr', kind: 'event', src: 'official', paid: true, free: false, title: 'Vinh Dự Vô Danh', titleEn: 'Nameless Honor', start: '2026-12-23T10:00:00+07:00', end: '2027-02-01T02:59:00+07:00' }];
  applyAiEvents(items, { game: 'hsr', ver: '4.8', url: 'u', by: 'haiku', events: [{ title: 'Nameless Honor', start: '2026-12-23T10:00:00+07:00', end: '2027-02-01T02:59:00+07:00', rewards: [{ name: 'Stellar Jade', qty: 680 }] }] });
  assert.equal(items[0].reward, undefined);
});

// ---- 8. estimated release dates ----
const patch = (game, v, start, end, extra) => ({ game, kind: 'patch', title: `Phiên bản ${v}`, start, end, ...extra });
const PATCHES = [
  patch('hsr', '4.8', '2026-12-23T05:00:00+07:00', '2027-02-01T05:00:00+07:00'),
  patch('hsr', '4.9', '2027-02-01T05:00:00+07:00', '2027-03-15T05:00:00+07:00', { predicted: true }),
  patch('zzz', '3.5', '2027-01-13T05:00:00+07:00', '2027-02-24T05:00:00+07:00', { predicted: true }),
  patch('gi', '7.3', '2026-12-15T05:00:00+07:00', '2027-01-26T05:00:00+07:00')
];
const up = (game, name, extra) => ({ id: name, game, name, status: 'official', src: 'official', ...extra });
const est = list => Object.fromEntries(estimateUpcomingDates(list, PATCHES, NOW).map(u => [u.name, u.date ? `${u.date.slice(0, 10)}${u.dateApprox ? '~' : ''}` : null]));

test('estimate: version start from patches or extrapolated; never for vague ranges or unknown major jumps', () => {
  assert.deepEqual(est([
    up('hsr', 'a', { version: '4.9' }), up('hsr', 'b', { version: '5.0' }), up('zzz', 'c', { when: 'Bản 3.6', date: null }),
    up('gi', 'd', { version: '8.0' }), up('hsr', 'e', { when: 'Các bản 4.x (từ 22/12)' }), up('zzz', 'f', { version: '3.5', date: '2027-01-14T11:00:00+07:00' }),
    up('gi', 'g', { version: '7.3' })
  ]), { a: '2027-02-01~', b: '2027-03-15~', c: '2027-02-24~', d: null, e: null, f: '2027-01-14', g: null });
});

test('estimate: drip marketing without a version means the next one', () => {
  const list = estimateUpcomingDates([up('gi', 'Pingmo', { announcedAt: '2026-12-22T10:00:00+07:00', note: 'n' })], PATCHES, NOW);
  assert.equal(list[0].date, '2027-01-26T05:00:00+07:00');
  assert.equal(list[0].note, 'n');
  const [rec] = upcomingFromArticles([{ id: 'gi-post-1', game: 'gi', title: 'Drip Marketing | Pingmo', text: '', url: 'https://www.hoyolab.com/article/1', date: '2026-12-22T03:00:00.000Z', source: 'HoYoLAB' }], { now: NOW });
  assert.equal(rec.announcedAt, '2026-12-22T10:00:00+07:00');
});

test('estimate: the post date of a stored entry comes from the article it links to', () => {
  const [u] = estimateUpcomingDates(stampAnnounced([up('gi', 'Qingping', { url: 'https://www.hoyolab.com/article/2' })], [{ url: 'https://www.hoyolab.com/article/2', date: '2026-12-22T10:03:06.000Z' }]), PATCHES, NOW);
  assert.equal(u.announcedAt, '2026-12-22T17:03:00+07:00');
  assert.equal(u.date, '2027-01-26T05:00:00+07:00');
});

test('estimate: approximate dates are recomputed, lose to real ones and never expire an entry', () => {
  const old = up('gi', 'Pingmo', { date: '2026-12-01T00:00:00+07:00', dateApprox: true, updatedAt: '2026-12-24T00:00:00+07:00', sources: ['HoYoLAB'] });
  const [kept] = mergeUpcoming([old], [], { now: NOW });
  assert.equal(kept.name, 'Pingmo');
  assert.equal(kept.date, undefined);
  assert.equal(kept.dateApprox, undefined);
  const [real] = mergeUpcoming([old], [up('gi', 'Pingmo', { status: 'beta', src: 'wiki', date: '2027-01-30T00:00:00+07:00' })], { now: NOW });
  assert.equal(real.date, '2027-01-30T00:00:00+07:00');
  assert.equal(real.dateApprox, undefined);
  assert.equal(estimateUpcomingDates([old], [], NOW)[0].date, undefined);
});

test('review fixes: a paid event does not become free from the calendar copy; no third AI call when nobody answers', async () => {
  let calls = 0;
  await extractPictures({ ...PIC, cache: {}, ask: async () => { calls++; throw new Error('spawn claude ENOENT'); } });
  assert.equal(calls, 2);
});
