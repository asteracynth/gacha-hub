import test from 'node:test';
import assert from 'node:assert/strict';
import { stripInternalKeys, findInternalKeys } from '../../crawler/lib/util.mjs';

test('stripInternalKeys removes all underscore-prefixed keys across every exported array and nested object', () => {
  const input = {
    updatedAt: '2026-12-17T09:27:00+07:00',
    _meta: 'internal',
    items: [{ id: 'gi-1', title: 'Event', _text: 'raw text', nested: { ok: 1, _debug: true } }],
    floating: [{ id: 'pp-gm-1', title: 'Float', _text: 'leaked', _detail: '/events/x' }],
    upcoming: [{ id: 'hsr-up-1', name: 'Char', _tmp: 123 }],
    codes: [{ game: 'gi', code: 'ABC', _raw: 'x' }]
  };

  const cleaned = stripInternalKeys(input);

  assert.deepEqual(cleaned, {
    updatedAt: '2026-12-17T09:27:00+07:00',
    items: [{ id: 'gi-1', title: 'Event', nested: { ok: 1 } }],
    floating: [{ id: 'pp-gm-1', title: 'Float' }],
    upcoming: [{ id: 'hsr-up-1', name: 'Char' }],
    codes: [{ game: 'gi', code: 'ABC' }]
  });
  // Does not mutate original input
  assert.equal(input.floating[0]._text, 'leaked');
  assert.deepEqual(findInternalKeys(cleaned, 'feed'), []);
});

test('findInternalKeys reports exact paths of leaked underscore keys', () => {
  const dirty = {
    items: [{ id: 'a', ok: true, extra: { _secret: 1 } }],
    floating: [{ id: 'b', _text: 'leak' }],
    codes: [{ code: 'XYZ' }]
  };
  assert.deepEqual(findInternalKeys(dirty, 'feed'), [
    'feed.items[0].extra._secret',
    'feed.floating[0]._text'
  ]);
  assert.deepEqual(findInternalKeys({ items: [{ id: 'a', reward_type: 'ok' }] }, 'feed'), []);
});
