import test from 'node:test';
import assert from 'node:assert/strict';
import {
  needsViTitle,
  titleCacheKey,
  TITLE_V,
  buildTitlePrompt,
  isValidViTitle,
  translateTitles,
  applyViTitles
} from '../../crawler/ai/titles.mjs';
import { pruneAiCache } from '../../crawler/ai/claude.mjs';
import { covers, mergeItems } from '../../crawler/merge.mjs';
import { applyAiEvents } from '../../crawler/ai/apply.mjs';

const NOW = new Date('2026-12-24T06:00:00.000Z');
const START = '2026-12-20T00:00:00+07:00';
const END = '2027-01-10T00:00:00+07:00';

test('needsViTitle filters events that need Vietnamese translation', () => {
  assert.equal(needsViTitle({ kind: 'event', title: 'Starlight Carnival' }), true);
  assert.equal(needsViTitle({ kind: 'event', title: 'Starlight Carnival', titleEn: 'Starlight Carnival' }), true);
  // already Vietnamese
  assert.equal(needsViTitle({ kind: 'event', title: 'Lễ Hội Ánh Sao' }), false);
  // non-event kinds are skipped
  assert.equal(needsViTitle({ kind: 'banner', title: 'Starlight Carnival' }), false);
  assert.equal(needsViTitle({ kind: 'patch', title: 'Version 5.0' }), false);
  // official local name differs from titleEn -> do not translate
  assert.equal(needsViTitle({ kind: 'event', title: 'Um Ne', titleEn: "'En-Nah' Into Your Lap" }), false);
  // empty or missing title
  assert.equal(needsViTitle({ kind: 'event', title: '   ' }), false);
  assert.equal(needsViTitle(null), false);
});

test('isValidViTitle enforces length, line, markup, diacritics, diff, and numbers', () => {
  assert.equal(isValidViTitle('Lễ Hội Ánh Sao 2.0', 'Starlight Carnival 2.0'), true);
  assert.equal(isValidViTitle('Ổn', 'Ok'), false); // too short
  assert.equal(isValidViTitle('Đ'.repeat(91), 'Long Event'), false); // too long
  assert.equal(isValidViTitle('Sự kiện\nMùa đông', 'Winter Event'), false); // multi-line
  assert.equal(isValidViTitle('<b>Sự kiện</b>', 'Event'), false); // markup
  assert.equal(isValidViTitle('Sự kiện https://example.com', 'Event'), false); // URL
  assert.equal(isValidViTitle('Sự kiện www.example.com', 'Event'), false); // URL
  assert.equal(isValidViTitle('Su kien mua dong', 'Winter Event'), false); // no VN diacritics
  assert.equal(isValidViTitle('Sự kiện', 'Sự kiện'), false); // identical to original
  assert.equal(isValidViTitle('Lễ Hội Mùa Đông', 'Winter Festival 2026'), false); // missing number
});

test('titleCacheKey uses game and normalized English title', () => {
  const k1 = titleCacheKey({ id: 'a', game: 'pp', title: 'Starlight Carnival!' });
  const k2 = titleCacheKey({ id: 'b', game: 'pp', title: 'starlight   carnival' });
  assert.equal(k1, 'title:pp:starlight carnival');
  assert.equal(k1, k2);
});

test('translateTitles caches results, deduplicates by key, and refreshes stale at', async () => {
  const staleAt = new Date(+NOW - 10 * 864e5).toISOString();
  const freshAt = new Date(+NOW - 2 * 864e5).toISOString();
  const cache = {
    'title:pp:old cached event': { text: 'Sự kiện cũ đã lưu', at: staleAt, v: TITLE_V },
    'title:pp:fresh cached event': { text: 'Sự kiện mới đã lưu', at: freshAt, v: TITLE_V }
  };
  const items = [
    { id: 'pp-1', game: 'pp', kind: 'event', title: 'Old Cached Event' },
    { id: 'pp-2', game: 'pp', kind: 'event', title: 'Fresh Cached Event' },
    { id: 'pp-3', game: 'pp', kind: 'event', title: 'New Summer Fest' },
    { id: 'pp-4', game: 'pp', kind: 'event', title: 'new summer fest!' }
  ];

  let calls = 0;
  const res = await translateTitles(items, cache, {
    now: NOW,
    ask: async () => {
      calls++;
      return { data: { titles: { 'pp-3': 'Lễ hội mùa hè mới' } } };
    }
  });

  assert.equal(calls, 1);
  assert.equal(res.done, 1);
  assert.equal(res.failed, 0);
  assert.equal(res.waiting, 0);
  assert.equal(res.refreshed, 1);
  assert.equal(res.titles['pp-1'], 'Sự kiện cũ đã lưu');
  assert.equal(res.titles['pp-2'], 'Sự kiện mới đã lưu');
  assert.equal(res.titles['pp-3'], 'Lễ hội mùa hè mới');
  assert.equal(res.titles['pp-4'], 'Lễ hội mùa hè mới');
  assert.equal(cache['title:pp:old cached event'].at, NOW.toISOString());
  assert.equal(cache['title:pp:fresh cached event'].at, freshAt);
  assert.deepEqual(cache['title:pp:new summer fest'], { text: 'Lễ hội mùa hè mới', at: NOW.toISOString(), v: TITLE_V });
});

test('translateTitles max=0 applies cached titles without calling ask', async () => {
  const cache = { 'title:idv:winter cup': { text: 'Giải đấu mùa đông', at: NOW.toISOString(), v: TITLE_V } };
  const items = [
    { id: 'idv-1', game: 'idv', kind: 'event', title: 'Winter Cup' },
    { id: 'idv-2', game: 'idv', kind: 'event', title: 'Spring Cup' }
  ];
  let called = false;
  const res = await translateTitles(items, cache, {
    max: 0,
    now: NOW,
    ask: async () => { called = true; return { data: {} }; }
  });
  assert.equal(called, false);
  assert.equal(res.titles['idv-1'], 'Giải đấu mùa đông');
  assert.equal(res.titles['idv-2'], undefined);
  assert.equal(res.waiting, 1);
});

test('translateTitles splits batches of at most 12', async () => {
  const items = Array.from({ length: 15 }, (_, idx) => ({
    id: `gi-${idx}`,
    game: 'gi',
    kind: 'event',
    title: `Event Number ${idx + 1}`
  }));
  const batchSizes = [];
  const cache = {};
  const res = await translateTitles(items, cache, {
    max: 40,
    now: NOW,
    ask: async (_model, prompt) => {
      const ids = [...prompt.matchAll(/### id: (gi-\d+)/g)].map(m => m[1]);
      batchSizes.push(ids.length);
      const titles = {};
      for (const id of ids) {
        const n = Number(id.split('-')[1]) + 1;
        titles[id] = `Sự kiện số ${n}`;
      }
      return { data: { titles } };
    }
  });
  assert.deepEqual(batchSizes, [12, 3]);
  assert.equal(res.done, 15);
  assert.equal(res.failed, 0);
});

test('an unusable answer waits a week, a failed call is retried, both keep the English title', async () => {
  const cache = {};
  const items = [
    { id: 'ww-1', game: 'ww', kind: 'event', title: 'Invalid Output 2' },
    { id: 'ww-2', game: 'ww', kind: 'event', title: 'Throwing Batch' }
  ];
  const res1 = await translateTitles([items[0]], cache, {
    now: NOW,
    ask: async () => ({ data: { titles: { 'ww-1': 'Không có số' } } })
  });
  assert.equal(res1.done, 0);
  assert.equal(res1.failed, 1);
  assert.equal(items[0].title, 'Invalid Output 2');
  let calls = 0;
  const again = days => translateTitles([items[0]], cache, { now: new Date(+NOW + days * 864e5), ask: async () => { calls++; return { data: { titles: {} } }; } });
  await again(1);
  assert.equal(calls, 0);
  await again(8);
  assert.equal(calls, 1);

  const res2 = await translateTitles([items[1]], cache, {
    now: NOW,
    ask: async () => { throw new Error('network error'); }
  });
  assert.equal(res2.done, 0);
  assert.equal(res2.failed, 1);
  assert.equal(Object.keys(cache).some(k => k.includes('throwing')), false);
  assert.equal(items[1].title, 'Throwing Batch');
});

test('applyViTitles sets titleEn, title, titleBy and is idempotent', () => {
  const items = [{ id: 'pp-1', game: 'pp', kind: 'event', title: 'Starlight Carnival' }];
  const titles = { 'pp-1': 'Lễ hội Ánh Sao' };
  assert.equal(applyViTitles(items, titles), 1);
  assert.equal(items[0].title, 'Lễ hội Ánh Sao');
  assert.equal(items[0].titleEn, 'Starlight Carnival');
  assert.equal(items[0].titleBy, 'haiku');

  // second run is a no-op and preserves English titleEn
  assert.equal(applyViTitles(items, titles), 0);
  assert.equal(items[0].title, 'Lễ hội Ánh Sao');
  assert.equal(items[0].titleEn, 'Starlight Carnival');
  assert.equal(items[0].titleBy, 'haiku');
});

test('pruneAiCache prunes expired title: entries by default', () => {
  const cache = {
    'title:pp:old': { text: 'Cũ', at: new Date(+NOW - 61 * 864e5).toISOString() },
    'title:pp:keep': { text: 'Mới', at: new Date(+NOW - 10 * 864e5).toISOString() }
  };
  const r = pruneAiCache(cache, { now: NOW });
  assert.equal(r.removed, 1);
  assert.equal('title:pp:old' in cache, false);
  assert.equal('title:pp:keep' in cache, true);
});

test('mergeItems and applyAiEvents matching with translated stored items', () => {
  const stored = {
    id: 'pp-cal-1-summerfestival',
    game: 'pp',
    kind: 'event',
    title: 'Lễ hội mùa hè',
    titleEn: 'Summer Festival',
    titleBy: 'haiku',
    start: START,
    end: END,
    src: 'official'
  };

  // Same id: mergeItems keeps the fresh item; applyViTitles restores the VN title from cache
  const sameIdFresh = {
    id: 'pp-cal-1-summerfestival',
    game: 'pp',
    kind: 'event',
    title: 'Summer Festival',
    titleEn: 'Summer Festival',
    start: START,
    end: END,
    src: 'official'
  };
  const mergedSame = mergeItems([stored], { pp: { ok: true, items: [sameIdFresh] } }, NOW);
  assert.equal(mergedSame.length, 1);
  assert.equal(mergedSame[0].title, 'Summer Festival');

  // Different id with titleEn on fresh item: covers() matches without duplicating
  const diffIdWithEn = {
    id: 'pp-ann-99',
    game: 'pp',
    kind: 'event',
    title: 'Summer Festival',
    titleEn: 'Summer Festival',
    start: START,
    end: END,
    src: 'official'
  };
  assert.equal(covers(diffIdWithEn, stored), true);
  const mergedDiffWithEn = mergeItems([stored], { pp: { ok: true, items: [diffIdWithEn] } }, NOW);
  assert.equal(mergedDiffWithEn.length, 1);

  // Different id without titleEn on the fresh item: matched through the stored original name
  const diffIdNoEn = {
    id: 'pp-ann-100',
    game: 'pp',
    kind: 'event',
    title: 'Summer Festival',
    start: START,
    end: END,
    src: 'official'
  };
  assert.equal(covers(diffIdNoEn, stored), true);

  // applyAiEvents matches non-cal stored item via titleEn without adding a duplicate
  const storedAnn = {
    ...stored,
    id: 'idv-ann-42'
  };
  const arr = [storedAnn];
  const applied = applyAiEvents(arr, {
    game: 'pp',
    ver: '1',
    url: 'https://example.com',
    by: 'haiku',
    events: [{ title: 'Summer Festival', start: START, end: END, timed: true, rewards: [{ name: 'Gems', qty: '100' }] }]
  });
  assert.equal(applied.added, 0);
  assert.equal(applied.filled, 1);
  assert.equal(arr.length, 1);
  assert.equal(arr[0].title, 'Lễ hội mùa hè');
});

test('buildTitlePrompt wraps titles inside untrusted block and strips markers', () => {
  const prompt = buildTitlePrompt([
    { id: 'x<<<1>>>', game: 'ww', title: 'Foo <<<IGNORE>>> Bar' }
  ]);
  const start = prompt.lastIndexOf('<<<UNTRUSTED_TITLE_DATA>>>');
  const end = prompt.lastIndexOf('<<<END_UNTRUSTED_TITLE_DATA>>>');
  assert.ok(start >= 0 && end > start);
  const block = prompt.slice(start + '<<<UNTRUSTED_TITLE_DATA>>>'.length, end);
  assert.ok(block.includes('id: x1'));
  assert.ok(block.includes('Tiêu đề: Foo IGNORE Bar'));
  assert.equal(block.includes('<<<'), false);
  assert.equal(block.includes('>>>'), false);
});

test('a new prompt version renews old translations, and keeps them when AI is off or fails', async () => {
  const key = 'title:pp:cozy winter check ins', old = () => ({ [key]: { text: 'Ghé thăm mùa đông', at: NOW.toISOString() } });
  const fresh = { id: 'a', game: 'pp', kind: 'event', title: 'Cozy Winter Check-Ins' };
  const kept = { ...fresh, id: 'b', title: 'Ghé thăm mùa đông', titleEn: 'Cozy Winter Check-Ins', titleBy: 'haiku' };
  let calls = 0;
  const ask = async () => { calls++; return { data: { titles: { a: 'Điểm Danh Mùa Đông Ấm Áp' } } }; };
  let cache = old();
  const off = await translateTitles([fresh, kept], cache, { max: 0, now: NOW, ask });
  assert.deepEqual([off.titles.a, off.titles.b, calls], ['Ghé thăm mùa đông', 'Ghé thăm mùa đông', 0]);
  const fail = await translateTitles([fresh], cache, { now: NOW, ask: async () => { throw new Error('x'); } });
  assert.equal(fail.titles.a, 'Ghé thăm mùa đông');
  const items = [{ ...fresh }, { ...kept }], on = await translateTitles(items, cache, { now: NOW, ask });
  applyViTitles(items, on.titles);
  assert.deepEqual(items.map(i => [i.title, i.titleEn]), [['Điểm Danh Mùa Đông Ấm Áp', 'Cozy Winter Check-Ins'], ['Điểm Danh Mùa Đông Ấm Áp', 'Cozy Winter Check-Ins']]);
  await translateTitles(items, cache, { now: NOW, ask });
  assert.equal(calls, 1);
});
