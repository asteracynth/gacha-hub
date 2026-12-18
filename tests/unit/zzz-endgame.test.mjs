import test from 'node:test';
import assert from 'node:assert/strict';
import { parseZzzCyclePage, zzzCycle } from '../../crawler/rules.mjs';
import { fromServer, isoVN } from '../../crawler/lib/util.mjs';

// real infobox samples from zenless-zone-zero.fandom.com
const P_1202 = `{{Event Infobox\n|name = Deadly Assault\n|time_known        = yes\n|time_start        = 2026-12-02 11:00:00\n|time_start_offset = UTC+8\n|time_end          = 2026-12-18 03:59:59\n}}`;
const P_1120 = `{{Event Infobox\n|time_start        = 2026-11-20 04:00:00\n|time_end          = 2026-12-02 03:59:59\n|time_end_offset   = UTC+8\n}}`;
const P_SHIYU = `{{Event Infobox\n|time_start        = 2026-12-11 04:00:00\n|time_end          = 2026-12-25 03:59:59\n|time_start_offset =  \n}}`;
const S = (y, m, d) => fromServer(y, m, d, 4, 0);

test('parseZzzCyclePage reads real start/end (and per-field UTC offsets)', () => {
  const a = parseZzzCyclePage(P_1202);
  assert.equal(isoVN(a.s), '2026-12-02T10:00:00+07:00');
  assert.equal(isoVN(a.e), '2026-12-18T02:59:00+07:00');
  assert.equal(parseZzzCyclePage('no infobox'), null);
  assert.equal(isoVN(parseZzzCyclePage(P_1120).e), '2026-12-02T02:59:00+07:00');
});

test('a cycle longer than 14 days is not rolled forward: Deadly Assault 2026-12-02 still ends 12-18 (not 12-30)', () => {
  const starts = [S(2026, 11, 20), S(2026, 12, 2)];
  const c = zzzCycle(starts, parseZzzCyclePage(P_1202), new Date('2026-12-17T18:00:00Z')); // 12-18 01:00 VN
  assert.equal(isoVN(c.start), '2026-12-02T10:00:00+07:00');
  assert.equal(isoVN(c.end), '2026-12-18T02:59:00+07:00');
});

test('after the end with no newer page, roll two weeks from the real end', () => {
  const c = zzzCycle([S(2026, 12, 2)], parseZzzCyclePage(P_1202), new Date('2026-12-18T05:00:00Z'));
  assert.equal(isoVN(c.start), '2026-12-18T03:00:00+07:00');
  assert.equal(isoVN(c.end), '2027-01-01T02:59:00+07:00');
});

test('regular 14-day Shiyu cycle unchanged; no page falls back to next known start / +14d', () => {
  const now = new Date('2026-12-17T18:00:00Z');
  const c = zzzCycle([S(2026, 11, 27), S(2026, 12, 11)], parseZzzCyclePage(P_SHIYU), now);
  assert.equal(isoVN(c.start), '2026-12-11T03:00:00+07:00');
  assert.equal(isoVN(c.end), '2026-12-25T02:59:00+07:00');
  const f = zzzCycle([S(2026, 12, 2), S(2026, 12, 14)], null, new Date('2026-12-05T00:00:00Z'));
  assert.equal(isoVN(f.end), '2026-12-14T02:59:00+07:00');
  assert.equal(zzzCycle([S(2027, 1, 1)], null, now), null);
});

const P_1218 = (e = '2027-01-01 03:59:59') => `|time_start = 2026-12-18 04:00:00\n|time_end = ${e}`;
test('maintenance gap (12-02 06:00): upcoming page interval is shown, not +14d; notice 11:00 does not make a 7h cycle', () => {
  const now = new Date('2026-12-01T22:00:00Z'); // 12-02 06:00 UTC+8
  const notice = fromServer(2026, 12, 2, 11, 0);
  const c = zzzCycle([S(2026, 11, 20), S(2026, 12, 2), notice], parseZzzCyclePage(P_1202), now);
  assert.equal(isoVN(c.start), '2026-12-02T10:00:00+07:00');
  assert.equal(isoVN(c.end), '2026-12-18T02:59:00+07:00');
  const d = zzzCycle([S(2026, 11, 20), S(2026, 12, 2), notice], [parseZzzCyclePage(P_1120), parseZzzCyclePage(P_1202)], now);
  assert.equal(isoVN(d.end), '2026-12-18T02:59:00+07:00');
});
test('ended cycle with the next page already on the wiki shows the next cycle', () => {
  const now = new Date('2026-12-17T21:30:00Z'); // 12-18 05:30 UTC+8, 12-18 page not yet started? it started 04:00
  const c = zzzCycle([S(2026, 12, 2), S(2026, 12, 18)], [parseZzzCyclePage(P_1202), parseZzzCyclePage(P_1218())], now);
  assert.equal(isoVN(c.start), '2026-12-18T03:00:00+07:00');
  assert.equal(isoVN(c.end), '2027-01-01T02:59:00+07:00');
  const gap = zzzCycle([S(2026, 12, 2), S(2026, 12, 18)], [parseZzzCyclePage(P_1202), parseZzzCyclePage(P_1218())], new Date('2026-12-17T20:30:00Z')); // 04:30 UTC+8 not before start
  assert.equal(isoVN(gap.start), '2026-12-18T03:00:00+07:00');
});
test('future start in starts without its page: current page kept until it ends', () => {
  const c = zzzCycle([S(2026, 12, 2), S(2026, 12, 18)], parseZzzCyclePage(P_1202), new Date('2026-12-10T00:00:00Z'));
  assert.equal(isoVN(c.end), '2026-12-18T02:59:00+07:00');
});
test('parseZzzCyclePage tolerates null, slashes, 1-digit parts, missing or inverted end', () => {
  assert.equal(parseZzzCyclePage(null), null);
  assert.equal(parseZzzCyclePage(undefined), null);
  assert.equal(parseZzzCyclePage('|time_start = 2026-12-02 11:00:00'), null);
  assert.equal(parseZzzCyclePage('|time_start = 2026-12-18 04:00:00\n|time_end = 2026-12-02 03:59:59'), null);
  const p = parseZzzCyclePage('|time_start = 2026/12/2 4:00\n|time_end = 2026/12/18 03:59');
  assert.equal(isoVN(p.s), '2026-12-02T03:00:00+07:00');
});
