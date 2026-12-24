// The "name may differ at release" line on an upcoming card (web/app.js is a browser script: the helper is read from its source)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const src = readFileSync(new URL('../../web/app.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const body = src.match(/const upcomingAka = (u => \{\n[\s\S]*?\n\});?\n/);
const aka = new Function('esc', `return ${body[1]}`)(s => s);
const LINE = /Tên lúc ra mắt có thể khác/;

test('an officially announced character no longer says the name may differ; the alias stays', () => {
  const html = aka({ status: 'official', aliases: ['Madame Ping'], npcBefore: true });
  assert.doesNotMatch(html, LINE);
  assert.match(html, /Còn gọi là Madame Ping/);
});

test('an unannounced character that was an NPC still says so', () => {
  assert.match(aka({ status: 'beta', aliases: ['Madame Ping'], npcBefore: true }), LINE);
  assert.match(aka({ status: 'leak', npcBefore: true }), LINE);
  assert.equal(aka({ status: 'beta' }), '');
});
