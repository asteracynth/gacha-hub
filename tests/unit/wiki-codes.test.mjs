import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crawlWikiCodes } from '../../crawler/sources/wiki-codes.mjs';

// Fixtures are trimmed from the real wikitext of each page (fetched 2026-12-23).
const fx = n => readFileSync(new URL(`../fixtures/wiki-codes-${n}.wt`, import.meta.url), 'utf8');
const fake = text => async url => ({ parse: { wikitext: { '*': text } }, _url: url });
const run = (game, text, now) => crawlWikiCodes(game, { fetchJson: fake(text), now: Date.parse(now) });
const names = r => r.codes.map(c => c.code);

test('HSR: columns are code | server | reward | discovery | expiry (a [[a|b]] link in ref= no longer shifts them)', async () => {
  const r = await run('hsr', fx('hsr'), '2025-07-10T00:00:00Z');
  const c = r.codes.find(x => x.code === 'CREATIONNYMPH');
  assert.ok(c, 'CREATIONNYMPH should be active on 2025-07-10 (indef, found 2025-07-02)');
  assert.equal(c.reward, 'Stellar Jade ×60, Fuel ×1, Heroic Variable ×1');
  assert.equal(c.found, '2025-07-02');
  assert.equal(c.expires, null);
  assert.equal(c.expiresNote, 'Chưa rõ hạn');
  assert.ok(r.codes.every(x => x.reward !== 'A'), 'no row may take the server column as its reward');
});

test('HSR: a dated expiry is read from the expiry column (not the discovery date)', async () => {
  const r = await run('hsr', fx('hsr'), '2026-08-30T00:00:00Z');
  const c = r.codes.find(x => x.code === 'AHABLESSYOU');
  assert.ok(c);
  assert.equal(c.expires, '2026-10-31T23:59:00+00:00');
  assert.equal(c.expiresNote, 'Hạn theo wiki (giờ UTC)');
  assert.equal(c.reward, 'Stellar Jade ×100, Refined Aether ×4');
});

test('expired codes are dropped: past date expiry, and "YYYY-MM-DD HH:MM" expiry', async () => {
  const at = await run('hsr', fx('hsr'), '2026-08-30T00:00:00Z');
  assert.ok(!names(at).includes('SILVERWOLFLV999'), 'expired 2026-04-28');
  assert.ok(!names(at).includes('TB2NPKQ8USKF'), 'expired 2025-08-03 23:59');
  const later = await run('hsr', fx('hsr'), '2026-11-01T00:00:00Z');
  assert.ok(!names(later).includes('AHABLESSYOU'), 'expires 2026-10-31, so gone on 2026-11-01');
  assert.ok(names(at).includes('AHABLESSYOU'));
});

test('"exp" means expired: dropped even when found recently; indef/unknown follow the 120-day rule', async () => {
  // the wiki lists STARRAILFATE2026 (found 2026-07-24, "exp") under its "expired" marker
  const at = await run('hsr', fx('hsr'), '2026-08-30T00:00:00Z');
  assert.ok(!names(at).includes('STARRAILFATE2026'), 'exp: already expired');
  assert.ok(!names(at).includes('OMEGA'), 'indef, found 2025-11-07: too old');
  const row = (c, f, e) => `{{Redemption Code Row|${c}|A|{{Item List|Mora*1}}|${f}|${e}}}`;
  const r = await run('hsr', [row('INDEF1', '2026-12-01', 'indef'), row('UNKNOWN1', '2026-12-01', 'unknown'), row('OLD1', '2026-08-01', 'unknown'), row('BADTIME', '2026-12-20', '2026-12-30 12:75')].join('\n'), '2026-12-23T00:00:00Z');
  assert.deepEqual(names(r).sort(), ['INDEF1', 'UNKNOWN1']);
});

test('missing or invalid discovery date never lets an unknown-expiry code through', async () => {
  const text = `{{Redemption Code Row|NODATE1|ref=<!--<ref></ref>-->|A|{{Item List|Mora*1|mode=br}}||unknown}}
{{Redemption Code Row|BADDATE|ref=<!--<ref></ref>-->|A|{{Item List|Mora*1|mode=br}}|not-a-date|unknown}}
{{Redemption Code Row|FRESH1|ref=<!--<ref></ref>-->|A|{{Item List|Mora*1|mode=br}}|2026-12-20|unknown}}`;
  const r = await run('hsr', text, '2026-12-23T00:00:00Z');
  assert.deepEqual(names(r), ['FRESH1']);
  assert.equal(typeof r.warn, 'string', 'two bad rows out of three is more than half: this should warn');
});

test('CN-only servers are excluded', async () => {
  const r = await run('gi', fx('gi'), '2026-12-23T12:00:00Z');
  assert.ok(!names(r).includes('YUANSHEN'));
});

test('GI: columns are code | server | reward | discovery | expiry, with the 120-day rule for "unknown"', async () => {
  const r = await run('gi', fx('gi'), '2026-12-23T12:00:00Z');
  const pj = r.codes.find(x => x.code === 'PJ2KEBRAYSRM');
  assert.ok(pj, 'found 2026-10-23, 61 days before now');
  assert.equal(pj.reward, 'Primogem ×60, Adventurer\'s Experience ×5');
  assert.equal(pj.found, '2026-10-23');
  assert.equal(pj.expires, null);
  // a ";"-separated group is split into several codes
  assert.ok(names(r).includes('GS73XIABBB') && names(r).includes('GS73XANALH'));
  assert.equal(r.warn, undefined);
});

test('ZZZ: ref= rows (incl. <ref name ... group> with <code>) keep columns right and unknown expiry follows the 120-day rule', async () => {
  const r = await run('zzz', fx('zzz'), '2026-12-23T12:00:00Z');
  const inkshift = r.codes.find(x => x.code === 'INKSHIFT34');
  assert.ok(inkshift);
  assert.equal(inkshift.reward, 'Polychrome ×20, Denny ×2,222');
  assert.equal(inkshift.found, '2026-11-21');
  assert.ok(!names(r).includes('ZENLESSGIFT'), 'indef, found 2024-07-04: too old');
  assert.ok(names(r).includes('RETURN2ZZZ'));
  assert.equal(r.warn, undefined);
});

test('warn when most rows have moved columns (reward/date unparsable)', async () => {
  // reward and server swapped: the server letter lands in the reward slot, so the reward has no Item List and the date slot holds "A"
  const moved = `{{Redemption Code Row|MOVED1|ref=<!--<ref></ref>-->|{{Item List|Mora*1|mode=br}}|A|2026-12-20|2026-12-30}}
{{Redemption Code Row|MOVED2|ref=<!--<ref></ref>-->|{{Item List|Mora*1|mode=br}}|A|2026-12-20|2026-12-30}}
{{Redemption Code Row|OKAY1|ref=<!--<ref></ref>-->|A|{{Item List|Mora*1|mode=br}}|2026-12-20|2026-12-30}}`;
  const r = await run('hsr', moved, '2026-12-23T00:00:00Z');
  assert.equal(typeof r.warn, 'string');
  assert.match(r.warn, /cấu trúc|cột/);
  assert.deepEqual(names(r), ['OKAY1'], 'well-formed rows are still returned');
});

test('no warn when rows parse fine but all are expired or none is active', async () => {
  const text = `{{Redemption Code Row|OLD1|ref=<!--<ref></ref>-->|A|{{Item List|Mora*1|mode=br}}|2025-01-01|2025-02-01}}
{{Redemption Code Row|OLD2|ref=<!--<ref></ref>-->|A|{{Item List|Mora*1|mode=br}}|2025-01-01|2025-02-01}}`;
  const r = await run('hsr', text, '2026-12-23T00:00:00Z');
  assert.deepEqual(r.codes, []);
  assert.equal(r.warn, undefined);
  assert.equal(r.note, '0 code còn hiệu lực trên wiki');
});

test('HSR real fixture gives no warn', async () => {
  const r = await run('hsr', fx('hsr'), '2026-08-30T00:00:00Z');
  assert.equal(r.warn, undefined);
});

test('the fetched URL is the page of that game', async () => {
  let seen = '';
  await crawlWikiCodes('hsr', { fetchJson: async url => { seen = url; return { parse: { wikitext: { '*': fx('hsr') } } }; }, now: Date.parse('2026-08-30T00:00:00Z') });
  assert.match(seen, /^https:\/\/honkai-star-rail\.fandom\.com\/api\.php\?action=parse&page=Redemption_Code/);
});

test('CN-only row is dropped even when it is recent with unknown expiry; the same row on G is kept', async () => {
  const row = (server, code) => `{{Code Row<!--\n    -->|${code}|${server}<!--\n    -->|Mora*1<!--\n    -->|2026-12-20|unknown<!--\n-->}}`;
  const r = await run('gi', row('CN', 'CNONLY1') + '\n' + row('G', 'GLOBAL1'), '2026-12-23T00:00:00Z');
  assert.deepEqual(names(r), ['GLOBAL1']);
});

test('a live code with a missing discovery date is kept; a blank expiry follows the 120-day rule', async () => {
  const wt = `==Active Codes==
{{Redemption Code Row|KEEPME1|G|{{Item List|Stellar Jade*50}}||2026-12-31}}
{{Redemption Code Row|KEEPME2|G|{{Item List|Stellar Jade*50}}|2026-12-20|}}
{{Redemption Code Row|DROPME1|G|{{Item List|Stellar Jade*50}}||unknown}}
{{Redemption Code Row|DROPME2|G|{{Item List|Stellar Jade*50}}|2026-01-05|}}`;
  const r = await crawlWikiCodes('hsr', { fetchJson: async () => ({ parse: { wikitext: { '*': wt } } }), now: Date.parse('2026-12-23T00:00:00Z') });
  assert.deepEqual(r.codes.map(c => c.code), ['KEEPME1', 'KEEPME2']);
});
