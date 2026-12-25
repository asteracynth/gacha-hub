import { test } from 'node:test';
import assert from 'node:assert/strict';
import { listShift } from '../../crawler/sources/hoyo-ann.mjs';

const TEXT = {
  1: 'Event Duration\n2026/12/20 10:00:00 – 2027/01/04 03:59:00',
  2: 'Event Duration\n2026/12/22 10:00:00 – 2027/01/11 03:59:00',
  3: 'Event Duration\n2026/12/24 10:00:00 – 2027/01/18 03:59:00',
  4: 'No dates here'
};
const ends = (a, b, c) => [{ ann_id: 1, end_time: a }, { ann_id: 2, end_time: b }, { ann_id: 3, end_time: c }, { ann_id: 4, end_time: '2027-01-26 17:00:00' }];
const shift = list => listShift(list, id => TEXT[id]);

test('a list in Asia time needs no correction', () => {
  assert.equal(shift(ends('2027-01-04 03:59:00', '2027-01-11 03:59:00', '2027-01-18 03:59:00')), 0);
});
test('a list in American or European time is recognised from the notice texts', () => {
  assert.equal(shift(ends('2027-01-03 14:59:00', '2027-01-10 14:59:00', '2027-01-17 14:59:00')), 13);
  assert.equal(shift(ends('2027-01-03 20:59:00', '2027-01-10 20:59:00', '2027-01-17 20:59:00')), 7);
});
test('one odd notice, or no evidence, changes nothing', () => {
  assert.equal(shift(ends('2027-01-03 14:59:00', '2027-01-11 03:59:00', '2027-01-18 03:59:00')), 0);
  assert.equal(listShift([{ ann_id: 4, end_time: '2027-01-26 17:00:00' }], id => TEXT[id]), 0);
});
