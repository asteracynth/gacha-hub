import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PULL_CURRENCIES,
  CURRENCY_NAMES,
  PULL_CURRENCY_EXACT_RE,
  PULL_CURRENCY_RE,
  REWARD_AMOUNT_RE,
  singularCurrency
} from '../../crawler/lib/currencies.mjs';

test('PULL_CURRENCIES includes GI, ZZZ, HSR and WuWa', () => {
  assert.equal(PULL_CURRENCIES.gi.currency, 'Primogem');
  assert.equal(PULL_CURRENCIES.zzz.currency, 'Polychrome');
  assert.equal(PULL_CURRENCIES.hsr.currency, 'Stellar Jade');
  assert.equal(PULL_CURRENCIES.ww.currency, 'Astrite');
  assert.deepEqual(CURRENCY_NAMES, ['Primogem', 'Polychrome', 'Stellar Jade', 'Astrite']);
});

test('PULL_CURRENCY_EXACT_RE and PULL_CURRENCY_RE match all pull currencies including Stellar Jade', () => {
  for (const name of ['Primogem', 'Primogems', 'Polychrome', 'Polychromes', 'Stellar Jade', 'Stellar Jades', 'Astrite', 'Astrites']) {
    assert.equal(PULL_CURRENCY_EXACT_RE.test(name), true, `exact should match ${name}`);
    assert.equal(PULL_CURRENCY_RE.test(`${name} ×300`), true, `substring should match ${name}`);
  }
  for (const other of ['Mora', 'Credits', 'Oneiric Shard', 'Hero\'s Wit']) {
    assert.equal(PULL_CURRENCY_EXACT_RE.test(other), false, `exact should reject ${other}`);
    assert.equal(PULL_CURRENCY_RE.test(`${other} ×100`), false, `substring should reject ${other}`);
  }
});

test('singularCurrency normalizes plurals without breaking Pass', () => {
  assert.equal(singularCurrency('Stellar Jades'), 'Stellar Jade');
  assert.equal(singularCurrency('Primogems'), 'Primogem');
  assert.equal(singularCurrency('Star Rail Passes'), 'Star Rail Pass');
  assert.equal(singularCurrency('Star Rail Pass'), 'Star Rail Pass');
  assert.equal(singularCurrency('Star Rail Special Passes'), 'Star Rail Special Pass');
});

test('REWARD_AMOUNT_RE matches currencies and pull tickets', () => {
  const text = 'Rewards: Primogems ×400, Stellar Jade ×300, Star Rail Special Passes ×10, Star Rail Pass x2, Polychrome ×160, Astrites ×600.';
  const matches = [...text.matchAll(REWARD_AMOUNT_RE)].map(m => `${singularCurrency(m[1])} ×${m[2]}`);
  assert.deepEqual(matches, [
    'Primogem ×400',
    'Stellar Jade ×300',
    'Star Rail Special Pass ×10',
    'Star Rail Pass ×2',
    'Polychrome ×160',
    'Astrite ×600'
  ]);
});

test('REWARD_AMOUNT_RE handles thousands separators without swallowing trailing commas or sentence punctuation', () => {
  const cases = [
    ['Primogems ×1,600', ['Primogem ×1,600']],
    ['Stellar Jade ×1,600, Polychrome ×300, ', ['Stellar Jade ×1,600', 'Polychrome ×300']],
    ['Claim Astrites ×1,600.', ['Astrite ×1,600']],
    ['Total: Primogem ×12,000', ['Primogem ×12,000']]
  ];
  for (const [input, expected] of cases) {
    const matches = [...input.matchAll(REWARD_AMOUNT_RE)].map(m => `${singularCurrency(m[1])} ×${m[2]}`);
    assert.deepEqual(matches, expected, `failed for: ${input}`);
  }
});
