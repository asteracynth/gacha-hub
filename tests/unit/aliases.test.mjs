import test from 'node:test';
import assert from 'node:assert/strict';
import { mergeUpcoming, parseLeakVariantBase } from '../../crawler/merge.mjs';
import { enrichAliases } from '../../crawler/alias.mjs';
import { findWikiAlias } from '../../crawler/sources/wiki-images.mjs';

const NOW = new Date('2026-12-17T12:00:00+07:00');
const opts = { due: new Set(['hsr', 'gi', 'zzz']), released: new Map(), now: NOW };
const names = list => list.map(u => `${u.game}:${u.name}`);

const officialAfterflare = {
  game: 'hsr', name: 'Firefly • Afterflare', status: 'official', src: 'official',
  sourceName: 'HoYoLAB', sources: ['HoYoLAB'], url: 'https://www.hoyolab.com/article/1', version: '5.0'
};
const leakSp = {
  game: 'hsr', name: 'Firefly SP', status: 'leak', src: 'community',
  sourceName: 'StarRailLeaks (Telegram)', sources: ['StarRailLeaks (Telegram)'], url: 'https://t.me/StarRailLeaks/1'
};

test('parseLeakVariantBase recognises SP / Alter spellings only', () => {
  for (const n of ['Firefly SP', 'Firefly (SP)', 'Nicole (bản SP)', 'SP Firefly', 'Kafka Alter']) assert.ok(parseLeakVariantBase(n), n);
  assert.equal(parseLeakVariantBase('Firefly • Afterflare'), null);
  assert.equal(parseLeakVariantBase('Aspen'), null);
});

test('leak "X SP" merges into the single unreleased "X • Y" (either order, any run)', () => {
  for (const incoming of [[officialAfterflare, leakSp], [leakSp, officialAfterflare]]) {
    const out = mergeUpcoming([], incoming, opts);
    assert.deepEqual(names(out), ['hsr:Firefly • Afterflare']);
    assert.equal(out[0].status, 'official');
    assert.equal(out[0].src, 'official');
    assert.deepEqual(out[0].sources.sort(), ['HoYoLAB', 'StarRailLeaks (Telegram)']);
    assert.deepEqual(out[0].aliases, ['Firefly SP']);
  }
  // leak already stored from an earlier run, official arrives later
  const old = mergeUpcoming([], [leakSp], opts);
  assert.deepEqual(names(mergeUpcoming(old, [officialAfterflare], opts)), ['hsr:Firefly • Afterflare']);
});

test('several "X • …" variants -> "X SP" is not merged (ambiguous)', () => {
  const second = { ...officialAfterflare, name: 'Firefly • Other', url: 'https://www.hoyolab.com/article/2' };
  const out = mergeUpcoming([], [officialAfterflare, second, leakSp], opts);
  assert.deepEqual(names(out).sort(), ['hsr:Firefly SP', 'hsr:Firefly • Afterflare', 'hsr:Firefly • Other'].sort());
});

test('released "X • Y" does not count as a target; other game/other base untouched', () => {
  const released = new Map([['hsr', new Set(['fireflyafterflare'])]]);
  const out = mergeUpcoming([], [officialAfterflare, leakSp], { ...opts, released });
  assert.ok(names(out).includes('hsr:Firefly SP'));
  const zzz = { game: 'zzz', name: 'Firefly • Afterflare', status: 'official', src: 'official' };
  assert.equal(mergeUpcoming([], [zzz, leakSp], opts).length, 2);
  const lone = { game: 'zzz', name: 'Nicole (bản SP)', status: 'leak', src: 'community' };
  assert.deepEqual(names(mergeUpcoming([], [lone], opts)), ['zzz:Nicole (bản SP)']);
  const nicole = { game: 'zzz', name: 'Nicole • Verdant', status: 'official', src: 'official' };
  assert.deepEqual(names(mergeUpcoming([], [lone, nicole], opts)), ['zzz:Nicole • Verdant']);
});

test('one character with several names: Pingmo (datamine) + Madame Ping (alias) -> one entry', () => {
  const nanoka = {
    game: 'gi', name: 'Pingmo', status: 'beta', src: 'community', sourceName: 'nanoka', sources: ['nanoka'],
    aliases: ['Madame Ping'], npcBefore: true
  };
  const wikiEntry = { game: 'gi', name: 'Madame Ping', status: 'beta', src: 'wiki', sourceName: 'Genshin Wiki', sources: ['Genshin Wiki'] };
  const out = mergeUpcoming([], [nanoka, wikiEntry], opts);
  assert.equal(out.length, 1);
  assert.equal(out[0].name, 'Madame Ping'); // wiki > community
  assert.deepEqual(out[0].aliases, ['Pingmo']);
  assert.equal(out[0].npcBefore, true);
  assert.deepEqual(out[0].sources.sort(), ['Genshin Wiki', 'nanoka']);
});

test('official name chosen later: stored Pingmo + official "Ping Xyz" carrying alias Pingmo -> official name shown', () => {
  const stored = mergeUpcoming([], [{
    game: 'gi', name: 'Pingmo', status: 'beta', src: 'community', sourceName: 'nanoka', sources: ['nanoka'],
    aliases: ['Madame Ping'], npcBefore: true
  }], opts);
  const official = { game: 'gi', name: 'Pingxi', status: 'official', src: 'official', sourceName: 'HoYoLAB', sources: ['HoYoLAB'], aliases: ['Pingmo'], url: 'https://www.hoyolab.com/article/9' };
  const out = mergeUpcoming(stored, [official], opts);
  assert.equal(out.length, 1);
  assert.equal(out[0].name, 'Pingxi');
  assert.equal(out[0].status, 'official');
  assert.deepEqual(out[0].aliases.sort(), ['Madame Ping', 'Pingmo']);
  assert.equal(out[0].npcBefore, true);
  // datamine keeps re-reporting the old codename: still the same entry, name stays official
  const again = mergeUpcoming(out, [{ game: 'gi', name: 'Pingmo', status: 'beta', src: 'community', sourceName: 'nanoka', sources: ['nanoka'] }], opts);
  assert.equal(again.length, 1);
  assert.equal(again[0].name, 'Pingxi');
});

test('unrelated names with no shared alias stay separate', () => {
  const a = { game: 'gi', name: 'Pingmo', status: 'beta', src: 'community', aliases: ['Madame Ping'] };
  const b = { game: 'gi', name: 'Qingping', status: 'beta', src: 'community' };
  assert.equal(mergeUpcoming([], [a, b], opts).length, 2);
});

test('enrichAliases: cached, capped per game, skips official entries, errors ignored', async () => {
  const calls = [];
  const lookup = async (game, name) => {
    calls.push(name);
    if (name === 'Boom') throw new Error('net');
    return name === 'Pingmo' ? { alias: 'Madame Ping', npcBefore: true } : null;
  };
  const list = [
    { game: 'gi', name: 'Pingmo', status: 'beta', src: 'community' },
    { game: 'gi', name: 'Boom', status: 'beta', src: 'community' },
    { game: 'gi', name: 'Third', status: 'beta', src: 'community' },
    { game: 'gi', name: 'Official', status: 'official', src: 'official' },
    { game: 'gi', name: 'Has', status: 'beta', src: 'community', aliases: ['Known'] }
  ];
  const cache = {};
  const n = await enrichAliases(list, cache, lookup, { due: new Set(['gi']), now: NOW, maxPerGame: 2 });
  assert.equal(n, 1);
  assert.deepEqual(calls, ['Pingmo', 'Boom']);
  assert.deepEqual(list[0].aliases, ['Madame Ping']);
  assert.equal(list[0].npcBefore, true);
  assert.equal(list[2].aliases, undefined);
  // second run: Pingmo from cache, misses within ttl not retried, Third gets its turn
  calls.length = 0;
  await enrichAliases(list, cache, lookup, { due: new Set(['gi']), now: NOW, maxPerGame: 2 });
  assert.deepEqual(calls, ['Boom', 'Third']); // the errored lookup was not cached as a miss
  assert.equal(cache['gi:boom'], undefined);
  // "X SP" is never looked up as "X"
  calls.length = 0;
  await enrichAliases([{ game: 'gi', name: 'Pingmo SP', status: 'leak', src: 'community' }], {}, lookup, { now: NOW });
  assert.deepEqual(calls, []);
});

test('findWikiAlias: exactly one text hit on a character page -> alias; ambiguous or same name -> null', async () => {
  const mk = (hits, cats) => async url => url.includes('list=search')
    ? { query: { search: hits.map(title => ({ title })) } }
    : { query: { pages: { 1: { categories: cats.map(title => ({ title })) } } } };
  const r = await findWikiAlias('gi', 'Pingmo', { fetchJson: mk(['Madame Ping'], ['Category:Characters', 'Category:NPCs']) });
  assert.deepEqual({ alias: r.alias, npcBefore: r.npcBefore }, { alias: 'Madame Ping', npcBefore: true });
  assert.equal((await findWikiAlias('gi', 'Pingmo', { fetchJson: mk(['Madame Ping'], ['Category:Characters']) })).npcBefore, false);
  assert.equal(await findWikiAlias('gi', 'Qingping', { fetchJson: mk(['Jincui', 'Madame Ping'], ['Category:Characters']) }), null);
  assert.equal(await findWikiAlias('gi', 'Pingmo', { fetchJson: mk(['Pingmo'], ['Category:Characters']) }), null);
  assert.equal(await findWikiAlias('gi', 'Pingmo', { fetchJson: mk(['Adeptus'], ['Category:Factions']) }), null);
  // already-playable page, subpage: never an alias
  assert.equal(await findWikiAlias('gi', 'Pingmo', { fetchJson: mk(['Madame Ping'], ['Category:Characters', 'Category:Playable Characters']) }), null);
  assert.equal(await findWikiAlias('gi', 'Pingmo', { fetchJson: mk(['Madame Ping/Lore'], ['Category:Characters']) }), null);
  // network error is an error, not a miss
  await assert.rejects(findWikiAlias('gi', 'Pingmo', { fetchJson: async () => { throw new Error('x'); } }));
});

test('parseLeakVariantBase never cuts a word that merely ends in sp/alter', () => {
  for (const n of ['Walter', 'Wisp', 'Gasp', 'Jasper', 'Halter', 'Firefly (SP', 'Firefly SP)']) assert.equal(parseLeakVariantBase(n), null, n);
  assert.equal(parseLeakVariantBase('Firefly (bản SP)'), 'Firefly');
});

test('merge keeps the id of the older entry and remembers the other in ids', () => {
  const oldLeak = { ...leakSp, id: 'hsr-up-firefly-sp', firstSeen: '2026-12-15T22:14:00+07:00' };
  const off = { ...officialAfterflare, id: 'hsr-up-firefly-afterflare', firstSeen: '2026-12-12T11:00:00+07:00' };
  const out = mergeUpcoming([oldLeak], [off], opts);
  assert.equal(out.length, 1);
  assert.equal(out[0].id, 'hsr-up-firefly-afterflare');
  assert.deepEqual(out[0].ids, ['hsr-up-firefly-sp']);
  assert.deepEqual(out[0].aliases, ['Firefly SP']);
  // reverse: the leak was seen first -> its id (and the user's stars/pulls) survive the rename
  const first = { ...off, firstSeen: '2026-12-16T00:00:00+07:00' };
  const out2 = mergeUpcoming([{ ...oldLeak }], [first], opts);
  assert.equal(out2[0].id, 'hsr-up-firefly-sp');
  assert.deepEqual(out2[0].ids, ['hsr-up-firefly-afterflare']);
  assert.equal(out2[0].name, 'Firefly • Afterflare');
});

test('prefix collapse keeps the short entry aliases even when the long one has none', () => {
  const long = { game: 'gi', name: 'Kamisato Ayame', status: 'beta', src: 'community' };
  const short = { game: 'gi', name: 'Kamisato', status: 'beta', src: 'community', aliases: ['Blade Girl'] };
  const out = mergeUpcoming([], [long, short], opts);
  assert.equal(out.length, 1);
  assert.deepEqual(out[0].aliases, ['Blade Girl']);
});

test('alias equal to another entry own name does not chain-merge two different official banners', () => {
  const a = { game: 'gi', name: 'Alpha', status: 'official', src: 'official', date: '2026-12-20T10:00:00+07:00' };
  const b = { game: 'gi', name: 'Bravo', status: 'official', src: 'official', date: '2027-01-10T10:00:00+07:00', aliases: ['Alpha'] };
  assert.equal(mergeUpcoming([], [a, b], opts).length, 2);
});
