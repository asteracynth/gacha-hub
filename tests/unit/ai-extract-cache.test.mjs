import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FAIL_RETRY_DAYS,
  keyOf,
  getCachedExtraction,
  recordExtraction,
  extractPictures,
  signature
} from '../../crawler/ai/extract.mjs';
import { applyAiEvents } from '../../crawler/ai/apply.mjs';

const DAY = 864e5;

test('getCachedExtraction keeps legacy ok:true cache entries valid indefinitely', async () => {
  const urls = ['https://example.com/cal.png'];
  const key = keyOf(urls);
  const cache = {
    [key]: {
      ok: true,
      by: 'sonnet',
      title: 'Version 7.3 Event Calendar',
      at: '2026-10-01T00:00:00.000Z',
      events: [{ title: 'Test Event', start: '2026-12-16T09:00:00+07:00', end: '2026-12-21T02:59:00+07:00', rewards: [] }],
      tries: []
    }
  };
  const now = new Date('2026-12-17T00:00:00.000Z');
  const hit = getCachedExtraction(cache, key, { title: 'Version 7.3 Event Calendar', urls, now });
  assert.equal(hit?.ok, true);

  // extractPictures returns cached result without calling sharp or network
  const res = await extractPictures({ key, title: 'Version 7.3 Event Calendar', urls, ctx: {}, sharp: null, cache, now });
  assert.equal(res.cached, true);
  assert.equal(res.ok, true);
  assert.equal(res.events.length, 1);
});

test('failed extraction is cached with timestamp and skipped within cooldown window', async () => {
  const urls = ['https://example.com/bad-wallpaper.png'];
  const key = keyOf(urls);
  const cache = {};
  const t0 = new Date('2026-12-10T00:00:00.000Z');

  const stored = recordExtraction(cache, key, {
    chosen: null,
    title: 'Bad Post',
    urls,
    tries: [{ model: 'haiku-1', problems: ['không đọc được event nào'] }],
    now: t0
  });
  assert.equal(stored.ok, false);
  assert.equal(cache[key].at, t0.toISOString());
  assert.equal(cache[key].urlsHash, key);

  // 1 day later: still cached, extractPictures does not invoke sharp/AI
  const t1 = new Date(+t0 + 1 * DAY);
  assert.ok(getCachedExtraction(cache, key, { title: 'Bad Post', urls, now: t1 }));
  const res = await extractPictures({ key, title: 'Bad Post', urls, ctx: {}, sharp: null, cache, now: t1 });
  assert.equal(res.cached, true);
  assert.equal(res.ok, false);

  // 6 days 23 hours later: still cached
  const t6 = new Date(+t0 + (FAIL_RETRY_DAYS * DAY - 36e5));
  assert.ok(getCachedExtraction(cache, key, { title: 'Bad Post', urls, now: t6 }));

  // After FAIL_RETRY_DAYS: cache expires so crawler can retry
  const t7 = new Date(+t0 + FAIL_RETRY_DAYS * DAY + 60e3);
  assert.equal(getCachedExtraction(cache, key, { title: 'Bad Post', urls, now: t7 }), null);
});

test('failed extraction cache invalidates early when post content changes', () => {
  const urls1 = ['https://example.com/v1.png'];
  const urls2 = ['https://example.com/v2.png'];
  const key = keyOf(urls1);
  const cache = {};
  const t0 = new Date('2026-12-10T00:00:00.000Z');
  const t1 = new Date(+t0 + 1 * DAY);

  recordExtraction(cache, key, { chosen: null, title: 'Event Calendar', urls: urls1, tries: [], now: t0 });

  // Different image URLs -> retry
  assert.equal(getCachedExtraction(cache, key, { title: 'Event Calendar', urls: urls2, now: t1 }), null);
  assert.equal(getCachedExtraction(cache, keyOf(urls2), { title: 'Event Calendar', urls: urls2, now: t1 }), null);

  // Edited title -> retry
  assert.equal(getCachedExtraction(cache, key, { title: 'Event Calendar (Updated)', urls: urls1, now: t1 }), null);
});

test('signature and applyAiEvents recognize Stellar Jade alongside other pull currencies', () => {
  const start = new Date('2026-12-16T02:00:00.000Z');
  const end = new Date('2026-12-26T19:59:00.000Z');
  const sigA = signature([{ title: 'Stellar Shimmer', start, end, rewards: [{ name: 'Stellar Jade', qty: 300 }] }]);
  const sigB = signature([{ title: 'Stellar Shimmer', start, end, rewards: [{ name: 'Stellar Jade', qty: 500 }] }]);
  assert.notEqual(sigA, sigB, 'Stellar Jade amount mismatch must change signature');

  const items = [];
  const added = applyAiEvents(items, {
    game: 'hsr',
    ver: '4.8',
    url: 'https://www.hoyolab.com/article/1',
    by: 'haiku',
    events: [{
      title: 'Stellar Shimmer',
      start: '2026-12-16T09:00:00+07:00',
      end: '2026-12-27T02:59:00+07:00',
      timed: true,
      rewards: [{ name: 'Stellar Jade', qty: 500 }, { name: 'Credits', qty: 20000 }],
      summary: ''
    }]
  });
  assert.equal(added.added, 1);
  assert.equal(items[0].free, true);
  assert.equal(items[0].reward, 'Stellar Jade ×500, Credits ×20000');

  // Existing HSR event already having Stellar Jade amount should not be overwritten
  const existing = [{
    id: 'hsr-ann-999',
    game: 'hsr',
    kind: 'event',
    title: 'Ánh Sao Rực Rỡ',
    titleEn: 'Stellar Shimmer',
    start: '2026-12-16T09:00:00+07:00',
    end: '2026-12-27T02:59:00+07:00',
    src: 'official',
    reward: 'Stellar Jade ×500',
    free: true
  }];
  const filled = applyAiEvents(existing, {
    game: 'hsr',
    ver: '4.8',
    url: 'https://www.hoyolab.com/article/1',
    by: 'haiku',
    events: [{
      title: 'Stellar Shimmer',
      start: '2026-12-16T09:00:00+07:00',
      end: '2026-12-27T02:59:00+07:00',
      timed: true,
      rewards: [{ name: 'Stellar Jade', qty: 400 }],
      summary: ''
    }]
  });
  assert.equal(filled.filled, 0);
  assert.equal(existing[0].reward, 'Stellar Jade ×500');
});
