import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import '../../web/planner.js';

const {Planner} = globalThis;
const income = JSON.parse(await fs.readFile(new URL('../../data/rules/income.json', import.meta.url), 'utf8'));

test('income.json defines hardPity, limited tickets, and standardTickets', () => {
  assert.equal(income.games.gi.hardPity, 90);
  assert.equal(income.games.hsr.hardPity, 90);
  assert.equal(income.games.zzz.hardPity, 90);
  assert.equal(income.games.ww.hardPity, 80);
  assert.deepEqual(income.games.gi.tickets, ['Intertwined Fate']);
  assert.deepEqual(income.games.hsr.tickets, ['Star Rail Special Pass']);
  assert.deepEqual(income.games.zzz.tickets, ['Encrypted Master Tape']);
  assert.deepEqual(income.games.ww.tickets, ['Radiant Tide']);
  assert.deepEqual(income.games.gi.standardTickets, ['Acquaint Fate']);
  assert.deepEqual(income.games.hsr.standardTickets, ['Star Rail Pass']);
  assert.deepEqual(income.games.zzz.standardTickets, ['Master Tape']);
  assert.deepEqual(income.games.ww.standardTickets, ['Lustrous Tide']);
});

test('parseReward counts limited tickets and currencies, ignores standard tickets', () => {
  assert.equal(Planner.parseReward('450 Primogem, Intertwined Fate ×2, Acquaint Fate ×3', income), 450 + 320);
  assert.equal(Planner.parseReward('Star Rail Pass ×5', income), 0);
  assert.equal(Planner.parseReward('Star Rail Special Pass ×3, 160 Stellar Jade', income), 480 + 160);
  assert.equal(Planner.parseReward('Encrypted Master Tape ×10, Master Tape ×5, 160 Polychrome', income), 1600 + 160);
  assert.equal(Planner.parseReward('5 Radiant Tide, 5 Lustrous Tide, Astrite ×320', income), 800 + 320);
});

test('nextEndgameDate steps 28-31 day modes by calendar month without drift', () => {
  const jan = new Date('2026-01-16T04:00:00Z');
  const feb = Planner.nextEndgameDate(jan, 30);
  const mar = Planner.nextEndgameDate(feb, 30);
  assert.equal(feb.toISOString(), '2026-02-16T04:00:00.000Z');
  assert.equal(mar.toISOString(), '2026-03-16T04:00:00.000Z');

  const short = Planner.nextEndgameDate('2026-01-10T00:00:00Z', 14);
  assert.equal(short.toISOString(), '2026-01-24T00:00:00.000Z');
});

test('pullCosts respects pity, guaranteed, and hardPity', () => {
  assert.deepEqual(Planner.pullCosts(0, false, 90), {oneFiveStar: 90, sure: 180});
  assert.deepEqual(Planner.pullCosts(50, false, 90), {oneFiveStar: 40, sure: 130});
  assert.deepEqual(Planner.pullCosts(50, true, 90), {oneFiveStar: 40, sure: 40});
  assert.deepEqual(Planner.pullCosts(79, true, 80), {oneFiveStar: 1, sure: 1});
  assert.deepEqual(Planner.pullCosts(99, true, 80), {oneFiveStar: 1, sure: 1});
});

test('migrateWallets uses largest L.pulls per game and keeps L.pulls untouched', () => {
  const state = {
    pulls: {'gi-a': 40, 'gi-b': 125, 'ww-x': 30},
    wallet: {}
  };
  const upcoming = [
    {id: 'gi-a', game: 'gi'},
    {id: 'gi-b', game: 'gi'},
    {id: 'ww-x', game: 'ww'}
  ];
  const res = Planner.migrateWallets(state, upcoming, income);
  assert.equal(res.migrated, true);
  assert.deepEqual(res.wallet.gi, {pulls: 125, pity: 0, guaranteed: false});
  assert.deepEqual(res.wallet.ww, {pulls: 30, pity: 0, guaranteed: false});
  assert.deepEqual(state.pulls, {'gi-a': 40, 'gi-b': 125, 'ww-x': 30});
});

test('planGame shares wallet across two dated characters and resets pity after first', () => {
  const now = new Date('2026-06-01T00:00:00Z');
  const chars = [
    {id: 'c1', game: 'gi', name: 'Char A', date: '2026-06-01T00:00:00Z', dateApprox: true},
    {id: 'c2', game: 'gi', name: 'Char B', date: '2026-06-01T00:00:00Z'}
  ];
  const gp = Planner.planGame('gi', chars, {
    now,
    items: [],
    income,
    wallet: {pulls: 200, pity: 40, guaranteed: true},
    spend: {card: false, bp: false},
    claimed: [],
    prio: []
  });
  const r1 = gp.byId.c1;
  const r2 = gp.byId.c2;
  assert.equal(r1.approx, true);
  assert.equal(r1.costOne, 50);
  assert.equal(r1.costSure, 50);
  assert.equal(r1.available, 200);
  assert.equal(r1.status, 'sure');
  assert.equal(r1.label, 'Đủ chắc chắn');

  // After c1, pity resets to 0 and guaranteed resets to false -> costSure = 180, available = 150
  assert.equal(r2.costOne, 90);
  assert.equal(r2.costSure, 180);
  assert.equal(r2.available, 150);
  assert.equal(r2.status, 'one');
  assert.equal(r2.label, 'Đủ 1 lần ra 5★');
});

test('planGame computes safe spend cap when later character has higher priority', () => {
  const now = new Date('2026-06-01T00:00:00Z');
  const chars = [
    {id: 'early', game: 'gi', name: 'Early', date: '2026-06-01T00:00:00Z'},
    {id: 'late', game: 'gi', name: 'Late', date: '2026-06-02T00:00:00Z'}
  ];
  const gp = Planner.planGame('gi', chars, {
    now,
    items: [],
    income,
    wallet: {pulls: 210, pity: 0, guaranteed: false},
    spend: {card: false, bp: false},
    claimed: [],
    prio: ['late', 'early']
  });
  // At 2026-06-02, 1 day * 60 / 160 = 0.375 -> floor(210.375 - 180) = 30
  assert.equal(gp.byId.early.canSpend, 30);
  assert.equal(gp.byId.early.hurtTarget.id, 'late');
  assert.equal(gp.byId.late.canSpend, null);
});

test('planGame handles 4-star, undated characters, and event date bounds', () => {
  const now = new Date('2026-06-01T00:00:00Z');
  const chars = [
    {id: 'four', game: 'zzz', name: 'FourStar', rarity: 'A-Rank', date: '2026-06-11T00:00:00Z'},
    {id: 'five', game: 'zzz', name: 'FiveStar', rarity: '5★', date: '2026-06-11T00:00:00Z'},
    {id: 'nodate', game: 'zzz', name: 'NoDate', rarity: '5★'}
  ];
  const items = [
    {id: 'ev-past', game: 'zzz', kind: 'event', free: true, start: '2026-05-01T00:00:00Z', end: '2026-05-20T00:00:00Z', reward: '1600 Polychrome'},
    {id: 'ev-future', game: 'zzz', kind: 'event', free: true, start: '2026-07-01T00:00:00Z', end: '2026-07-20T00:00:00Z', reward: '1600 Polychrome'},
    {id: 'ev-active', game: 'zzz', kind: 'event', free: true, start: '2026-06-02T00:00:00Z', end: '2026-06-08T00:00:00Z', reward: '320 Polychrome'}
  ];
  const gp = Planner.planGame('zzz', chars, {
    now,
    items,
    income,
    wallet: {pulls: 0, pity: 0, guaranteed: false},
    spend: {card: false, bp: false},
    claimed: [],
    prio: []
  });
  // Undated character is listed last with no numbers
  assert.equal(gp.results[gp.results.length - 1].id, 'nodate');
  assert.equal(gp.byId.nodate.status, 'no_date');
  assert.equal(gp.byId.nodate.available, null);

  // 4-star has no guarantee and does not reserve budget
  assert.equal(gp.byId.four.fourStar, true);
  assert.equal(gp.byId.four.costSure, null);
  assert.equal(gp.byId.four.label, '4★: không có mốc chắc chắn');
  assert.equal(gp.byId.five.reservedBefore, 0);

  // Only ev-active (320 = 2 pulls) + 10 days * 60 / 160 (3.75) = 5.75 -> floor 5
  assert.equal(gp.byId.five.available, 5);
  assert.equal(gp.byId.five.status, 'short');
  assert.equal(gp.byId.five.label, 'Thiếu 85 lượt');
});

test('monthly endgame: rounds that end on the 1st at 02:59 VN stay on the 1st, February included', () => {
  const P = globalThis.Planner;
  let d = new Date('2027-01-01T02:59:00+07:00');
  const out = [];
  for (let k = 0; k < 3; k++) { d = P.nextEndgameDate(d, 31); out.push(+d); }
  assert.deepEqual(out, ['2027-02-01', '2027-03-01', '2027-04-01'].map(x => +new Date(`${x}T02:59:00+07:00`)));
});

test('prioOrder: set order first, then by date', () => {
  assert.deepEqual(globalThis.Planner.prioOrder(['c', 'gone'], ['a', 'b', 'c']), ['c', 'a', 'b']);
});

test('pulls on a less wanted character can use up the guarantee: the later one is then counted at full cost', () => {
  const chars = [{ id: 'a', game: 'zzz', name: 'A', rarity: '5★', date: '2027-01-01T11:00:00+07:00' }, { id: 'b', game: 'zzz', name: 'B', rarity: '5★', date: '2027-01-13T11:00:00+07:00' }];
  const run = pulls => globalThis.Planner.planGame('zzz', chars, { now: new Date('2027-01-01T00:00:00+07:00'), items: [], income: { games: { zzz: { daily: 0, hardPity: 90 } } }, wallet: { pulls, pity: 40, guaranteed: true }, prio: ['b', 'a'] }).byId.a;
  assert.equal(run(150).canSpend, 0);
  assert.equal(run(200).canSpend, 20);
});

test('three characters: pulls are set aside only for the more wanted ones, and the cap agrees with the status', () => {
  const mk = (id, d) => ({ id, game: 'gi', name: id, rarity: '5★', date: `${d}T11:00:00+07:00` });
  const chars = [mk('x1', '2027-01-10'), mk('x2', '2027-02-10'), mk('x3', '2027-03-10')];
  const run = prio => globalThis.Planner.planGame('gi', chars, { now: new Date('2027-01-01T00:00:00+07:00'), items: [], income: { games: { gi: { daily: 0, hardPity: 90 } } }, wallet: { pulls: 300, pity: 0, guaranteed: false }, prio }).byId;
  const a = run(['x3', 'x2', 'x1']);
  // 120 spent on x1 still leaves 180 for x3; the note names the most wanted one
  assert.deepEqual([a.x3.status, a.x3.reservedBefore, a.x2.canSpend, a.x1.canSpend, a.x1.hurtTarget.id], ['sure', 0, 120, 120, 'x3']);
  const b = run([]);
  assert.deepEqual([b.x1.status, b.x2.status, b.x3.status, b.x1.canSpend], ['sure', 'one', 'short', null]);
});
