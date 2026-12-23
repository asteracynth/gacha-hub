import test from 'node:test';
import assert from 'node:assert/strict';
import {
  extractCharacterNamesFromTitle,
  buildReleasedMap,
  isReleasedCharacter,
  filterReleasedUpcoming
} from '../../crawler/sources/upcoming.mjs';
import { mergeUpcoming } from '../../crawler/merge.mjs';

const NOW = new Date('2026-12-23T12:00:00+07:00');
const KURO_URL = 'https://wutheringwaves.kurogame.com/en/main/news/detail/900001';
// Real nanoka ww released names that matter here (checked read-only on 2026-12-23).
const RELEASED_WW = ['Mornye', 'Aemeath', 'Rebecca', 'Lucy'];
const released = new Map([['ww', RELEASED_WW]]);

const staleOld = name => ({
  game: 'ww',
  name,
  status: 'official',
  src: 'official',
  sources: ['Kuro Games'],
  sourceName: 'Kuro Games',
  url: KURO_URL,
  via: 'title',
  firstSeen: '2026-12-16T10:00:00+07:00',
  updatedAt: '2026-12-16T10:00:00+07:00'
});
const OLD_FOUR = [
  'Astral Mapping—Mornye',
  'Guiding Starlance—Aemeath',
  'Fury-Type Arsenal—Rebecca',
  'Xeno-Domain Hacking—Lucy'
];

test('review titles with an em dash and no spaces give the clean character name', () => {
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | Astral Mapping—Mornye'), ['Mornye']);
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | Guiding Starlance—Aemeath'), ['Aemeath']);
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | Fury-Type Arsenal—Rebecca'), ['Rebecca']);
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | Xeno-Domain Hacking—Lucy'), ['Lucy']);
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | Fury-Type Arsenal - Rebecca'), ['Rebecca']);
});

test('profile reveal titles give the character name after the dash', () => {
  assert.deepEqual(extractCharacterNamesFromTitle('Profile Reveal | Crimson Ravine—Anna'), ['Anna']);
  assert.deepEqual(extractCharacterNamesFromTitle('Profile Reveal | Fury-Type Arsenal - Rebecca'), ['Rebecca']);
});

test('new characters in review titles are still extracted (Anna, Lucielle)', () => {
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | Crimson Ravine—Anna'), ['Anna']);
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | Fury-Type Arsenal—Lucielle'), ['Lucielle']);
});

test('titles of other games and other dash shapes keep their results', () => {
  assert.deepEqual(extractCharacterNamesFromTitle('Berta III'), []);
  assert.deepEqual(extractCharacterNamesFromTitle('Firefly • Afterflare'), []);
  assert.deepEqual(extractCharacterNamesFromTitle('Yangyang: Xuanling'), []);
  assert.deepEqual(extractCharacterNamesFromTitle('Innominate Negative | Lynx'), []);
  assert.deepEqual(extractCharacterNamesFromTitle('Lucy — Xeno-Domain Hacking'), ['Lucy']);
});

test('isReleasedCharacter matches an old "<Epithet>—<Name>" entry by its clean name', () => {
  const map = buildReleasedMap({ released, includeProtagonists: false });
  for (const n of OLD_FOUR) assert.equal(isReleasedCharacter('ww', n, map), true, n);
  assert.equal(isReleasedCharacter('ww', 'Anna', map), false);
  assert.equal(isReleasedCharacter('ww', 'Lucielle', map), false);
});

test('filterReleasedUpcoming drops the four stale ww entries and keeps Anna and Lucielle', () => {
  const list = [...OLD_FOUR, 'Anna', 'Lucielle'].map(n => ({ game: 'ww', name: n }));
  const kept = filterReleasedUpcoming(list, { released, includeProtagonists: false }).map(u => u.name);
  assert.deepEqual(kept, ['Anna', 'Lucielle']);
});

test('mergeUpcoming removes the four stale ww entries when the article is not in the crawl window', () => {
  const old = [...OLD_FOUR.map(staleOld), { ...staleOld('Anna'), url: undefined, sources: ['Kuro Games'], via: undefined }];
  const out = mergeUpcoming(old, [], { due: ['ww'], released, items: [], crawledArticles: [], now: NOW });
  assert.deepEqual(out.map(u => u.name), ['Anna']);
});

test('mergeUpcoming removes the four stale ww entries when the article is re-crawled', () => {
  const old = OLD_FOUR.map(staleOld);
  const crawledArticles = [{ game: 'ww', url: KURO_URL, title: true, text: true, full: true }];
  const incoming = ['Mornye', 'Aemeath', 'Rebecca', 'Lucy'].map(n => ({
    game: 'ww', name: n, status: 'official', src: 'official', sources: ['Kuro Games'], url: KURO_URL, via: 'title'
  }));
  const out = mergeUpcoming(old, incoming, { due: ['ww'], released, items: [], crawledArticles, now: NOW });
  assert.deepEqual(out, []);
});

test('SP/Alter variants written with a dash are not treated as the released base character', () => {
  const rel = new Map([['hsr', new Set(['firefly'])], ['ww', new Set(['rebecca', 'mornye'])]]);
  assert.equal(isReleasedCharacter('hsr', 'SP — Firefly', rel), false);
  assert.equal(isReleasedCharacter('ww', 'Alter - Rebecca', rel), false);
  assert.equal(isReleasedCharacter('ww', 'Astral Mapping—Mornye', rel), true);
});

test('a stray leading or trailing dash does not lose the name', () => {
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | Mornye—'), ['Mornye']);
  assert.deepEqual(extractCharacterNamesFromTitle('Resonator Review | —Mornye'), ['Mornye']);
});
