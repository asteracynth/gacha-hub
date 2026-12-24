import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { crawlKuro, eventSections } from '../../crawler/sources/kuro.mjs';
import { applyAiEvents } from '../../crawler/ai/apply.mjs';
import { mergeItems } from '../../crawler/merge.mjs';
import { sourceWarning } from '../../crawler/lib/health.mjs';
import { isoVN } from '../../crawler/lib/util.mjs';

const fx = n => JSON.parse(readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8'));
const BASE = 'https://hw-media-cdn-mingchao.kurogame.com/akiwebsite/website2.0/json/G152/en/';
const NOW = Date.parse('2026-12-23T12:00:00+07:00');
const DAY = 864e5;

// Fake CDN: menu and article JSON from the fixtures; any other id throws (like a 404).
function fakeFetch({ menu = fx('kuro-menu.json'), articles = {} } = {}) {
  const docs = { 6037: fx('kuro-article-6037.json'), 6027: fx('kuro-article-6027.json'), 5881: fx('kuro-article-5881.json'), ...articles };
  return async url => {
    if (url === BASE + 'ArticleMenu.json') return menu;
    const m = url.match(/article\/(\d+)\.json$/);
    if (m && docs[m[1]]) return docs[m[1]];
    throw new Error('not in fixture: ' + url);
  };
}
const banners = r => r.items.filter(i => i.kind === 'banner');
const patchOf = r => r.items.find(i => i.kind === 'patch');
const featuredNames = r => banners(r).flatMap(i => i.featured || []).sort();
const weaponNames = r => banners(r).map(i => i.weapon).filter(Boolean).sort();

test('4.0: no exact end yet, so patch item gets an approximate end and banners get a start', async () => {
  const r = await crawlKuro({ fetchJson: fakeFetch(), now: NOW });
  const p = patchOf(r);
  assert.equal(p.id, 'ww-v4.0');
  assert.equal(p.start, '2026-12-22T03:00:00+07:00'); // 04:00 UTC+8 maintenance start
  assert.equal(p.end, isoVN(new Date(Date.parse('2026-12-22T03:00:00+07:00') + 42 * DAY)));
  assert.equal(p.approxEnd, true);
  assert.deepEqual(featuredNames(r), ['Aemeath', 'Anna', 'Mornye']);
  assert.deepEqual(weaponNames(r), ['Everbright Polestar', 'Nightmare\'s Desire', 'Starfield Calibrator']);
  // start = maintenance start + 7h (11:00 UTC+8), end = "2027-01-14 09:59 (server time)" UTC+8
  for (const b of banners(r)) {
    assert.equal(b.start, '2026-12-22T10:00:00+07:00');
    assert.equal(b.end, '2027-01-14T08:59:00+07:00');
    assert.equal(b.src, 'official');
  }
  assert.equal(r.warn, '');
});

test('exact end from the article wins over the approximate end and has no approxEnd', async () => {
  const notes = fx('kuro-article-6037.json');
  // synthetic sentence in the real "conclusion of Version … ends at:" form
  notes.articleContent += '<p>The conclusion of Version 4.0 is set for the next phase. ends at: 2027-01-20 04:00</p>';
  const r = await crawlKuro({ fetchJson: fakeFetch({ articles: { 6037: notes } }), now: NOW });
  const p = patchOf(r);
  assert.equal(p.end, '2027-01-20T03:01:00+07:00'); // 04:00 + 1 min, as the code always did
  assert.equal(p.approxEnd, undefined);
});

test('unresolvable start: section is skipped, readable ones still returned, and a warn is set', async () => {
  // no 4.0 notes and no 4.0 preview in the list: nothing gives the start
  const menu = fx('kuro-menu.json').filter(a => a.articleId === 6027);
  const r = await crawlKuro({ fetchJson: fakeFetch({ menu }), now: NOW });
  assert.equal(banners(r).length, 0);
  assert.equal(patchOf(r), undefined);
  assert.match(r.warn, /6 banner/);
  assert.match(r.warn, /Anna/);
  assert.match(r.warn, /Mornye/);
});

test('banner of a version whose start is known only from its preview title', async () => {
  // no 4.0 patch notes in the list, only the 4.0 preview: Scheduled for Release on December 22nd
  const menu = fx('kuro-menu.json').filter(a => a.articleId !== 6037);
  const r = await crawlKuro({ fetchJson: fakeFetch({ menu }), now: NOW });
  assert.equal(banners(r).length, 6);
  for (const b of banners(r)) assert.equal(b.start, '2026-12-22T10:00:00+07:00');
  assert.equal(r.warn, '');
});

test('ended banners are dropped without a warn', async () => {
  const later = Date.parse('2027-02-01T12:00:00+07:00');
  const r = await crawlKuro({ fetchJson: fakeFetch(), now: later });
  assert.equal(banners(r).length, 0);
  assert.equal(r.warn, '');
  assert.equal(sourceWarning(r), '');
});

test('health: a warn from crawlKuro becomes the source warning', async () => {
  const menu = fx('kuro-menu.json').filter(a => a.articleId === 6027);
  const r = await crawlKuro({ fetchJson: fakeFetch({ menu }), now: NOW });
  assert.equal(sourceWarning(r), r.warn);
  assert.notEqual(sourceWarning(r), '');
});

test('merge: a community prediction replaced by the official banner keeps no note and leaves no duplicate', async () => {
  const r = await crawlKuro({ fetchJson: fakeFetch(), now: NOW });
  const old = [{
    id: 'ww-4.0-p1', game: 'ww', kind: 'banner', bannerType: 'character', title: 'Anna', featured: ['Anna'],
    start: '2026-12-22T10:00:00+07:00', end: '2027-01-12T10:59:00+07:00', src: 'community', note: 'Giờ ước tính'
  }];
  const out = mergeItems(old, { ww: { ok: true, items: r.items } }, new Date(NOW));
  const anna = out.filter(i => i.kind === 'banner' && (i.featured || []).includes('Anna'));
  assert.equal(anna.length, 1);
  assert.equal(anna[0].end, '2027-01-14T08:59:00+07:00');
  assert.equal(anna[0].src, 'official');
  assert.equal(anna[0].note, undefined);
  assert.ok(!out.some(i => i.id === 'ww-4.0-p1'));
});

const fakeKuro = (menu, bodies) => ({ now: Date.parse('2026-12-23T00:00:00Z'), fetchJson: async u => /ArticleMenu/.test(u) ? menu : { articleContent: `<p>${bodies[u.match(/article\/(\d+)\.json/)[1]] || ''}</p>` } });
const convene = v => `[Night Drowned in Crimson] Featured Resonator Convene During the event, 5-Star Resonator: Anna, 4-Star Resonators: Chixia, Mortefi, and Lumi receive boosted drop rates! ✦Duration✦ Version ${v} update - 2027-01-14 09:59 (server time)`;

test('notes without a maintenance time: banner start comes from the preview, or a warning, never from the article time', async () => {
  const notes = { articleId: 1, createTime: '2026-12-21 18:00:00', articleTitle: 'Patch Notes for Version 4.0: X' };
  const ban = { articleId: 2, createTime: '2026-12-19 11:00:00', articleTitle: '[Version 4.0 Featured Resonator/Weapon Convene: Phase I]' };
  const prev = { articleId: 3, createTime: '2026-12-10 11:00:00', articleTitle: 'Wuthering Waves Version Preview | Version 4.0 "X" Scheduled for Release on December 22nd (UTC+8)' };
  const a = await crawlKuro(fakeKuro([notes, ban, prev], { 2: convene('4.0') }));
  assert.equal(a.items.find(i => i.kind === 'banner').start, '2026-12-22T10:00:00+07:00');
  const b = await crawlKuro(fakeKuro([notes, ban], { 2: convene('4.0') }));
  assert.equal(b.items.filter(i => i.kind === 'banner').length, 0);
  assert.match(b.warn, /Anna/);
});

test('the next version is the nearest later one, and 4.10 comes after 4.9', async () => {
  const mk = (id, v, d) => ({ articleId: id, createTime: '2026-12-20 11:00:00', articleTitle: `Wuthering Waves Version Preview | Version ${v} "X" Scheduled for Release on ${d} (UTC+8)` });
  const notes = v => ({ articleId: 1, createTime: '2026-12-21 18:00:00', articleTitle: `Patch Notes for Version ${v}: X` });
  const body = { 1: 'Maintenance Time: 2026-12-22 04:00 - 2026-12-22 11:00 (UTC+8)' };
  const patches = r => r.items.filter(i => i.kind === 'patch').map(i => i.id);
  assert.deepEqual(patches(await crawlKuro(fakeKuro([notes('4.9'), mk(2, '4.10', 'January 30th')], body))), ['ww-v4.9', 'ww-v4.10']);
  assert.deepEqual(patches(await crawlKuro(fakeKuro([notes('4.0'), mk(3, '4.2', 'March 15th'), mk(2, '4.1', 'January 30th')], body))), ['ww-v4.0', 'ww-v4.1']);
});

test('a community event note still carries over to the official event', () => {
  const ev = { game: 'ww', kind: 'event', title: 'Square Up: Game of Fate', start: '2026-12-22T10:00:00+07:00', end: '2027-01-10T10:00:00+07:00' };
  const out = mergeItems([{ ...ev, id: 'ww-ev-1', src: 'community', note: 'Cần UL 20' }], { ww: { ok: true, items: [{ ...ev, id: 'ww-ann-1', src: 'official' }] } }, new Date(NOW));
  assert.equal(out.length, 1);
  assert.equal(out[0].note, 'Cần UL 20');
});

// ---- events: "[Name] <type> Event" sections of the newest Patch Notes ----
const evOf = r => r.items.filter(i => i.kind === 'event');
const EV4 = fx('kuro-article-6037-events.json');
const menu37 = [{ articleId: 5571, createTime: '2026-09-29 19:18:45', articleTitle: 'Patch Notes for Wuthering Waves Version 3.7: Prism\'s Illusion, Heart\'s Illumination' }];

test('events 4.0: dated sections become events, permanent ones are skipped without a warn', async () => {
  const r = await crawlKuro({ fetchJson: fakeFetch({ articles: { 6037: EV4 } }), now: NOW });
  assert.deepEqual(evOf(r).map(i => i.title).sort(), ['Beyond the Waves: Sierra Buffalo', 'Dream in the Shell', 'Gifts of Wilderness', 'Square Up: Game of Fate', 'Sync Simulation', 'Traces of the Past']);
  const by = t => evOf(r).find(i => i.title === t);
  assert.deepEqual({ id: by('Square Up: Game of Fate').id, start: by('Square Up: Game of Fate').start, end: by('Square Up: Game of Fate').end }, { id: 'ww-ann-6037-ev-square-up-game-of-fate', start: '2026-12-22T10:00:00+07:00', end: '2027-02-01T10:59:00+07:00' });
  assert.equal(by('Traces of the Past').start, '2026-12-31T03:00:00+07:00'); // explicit date, 04:00 UTC+8: no LIVE_DELAY
  assert.equal(by('Traces of the Past').end, '2027-01-14T02:59:00+07:00');
  assert.equal(by('Gifts of Wilderness').start, '2026-12-22T10:00:00+07:00'); // "Version 4.0 Update": maintenance start + 7h
  assert.equal(by('Gifts of Wilderness').end, '2027-02-01T02:59:00+07:00');
  assert.equal(by('Dream in the Shell').start, '2027-01-14T09:00:00+07:00');
  for (const e of evOf(r)) {
    assert.equal(e.game, 'ww');
    assert.equal(e.src, 'official');
    assert.equal(e.url, 'https://wutheringwaves.kurogame.com/en/main/news/detail/6037');
    assert.equal(e.titleEn, e.title);
    assert.match(e._text, /event\./);
  }
  assert.match(by('Square Up: Game of Fate')._text, /Leisure event\. A game called/);
  assert.match(r.note, /6 sự kiện/);
  assert.equal(r.warn, '');
  assert.ok(!r.items.some(i => /Mechsuit|Buffalo Gold|New Fed/.test(i.title)));
});

test('events: a dated section whose Duration cannot be read is counted in the warn, the rest is kept', async () => {
  const bad = { ...EV4, articleContent: EV4.articleContent.replace('2027-01-21 04:00 - 2027-02-01 03:59', 'to be announced') };
  const r = await crawlKuro({ fetchJson: fakeFetch({ articles: { 6037: bad } }), now: NOW });
  assert.equal(evOf(r).length, 5);
  assert.ok(!evOf(r).some(i => i.title.startsWith('Beyond')));
  assert.match(r.warn, /1 sự kiện Kuro không đọc được ngày, bỏ qua: Beyond the Waves: Sierra Buffalo/);
});

test('events: ended events (more than 2 days) are skipped silently', async () => {
  const r = await crawlKuro({ fetchJson: fakeFetch({ articles: { 6037: EV4 } }), now: Date.parse('2027-02-05T12:00:00+07:00') });
  assert.equal(evOf(r).length, 0);
  assert.equal(r.warn, '');
});

test('events: a 3.7 article with variant headings and durations (category bracket, Web, colon suffix, Duration with a bar)', async () => {
  const r = await crawlKuro({ fetchJson: fakeFetch({ menu: menu37, articles: { 5571: fx('kuro-article-5571-events.json') } }), now: Date.parse('2026-10-01T12:00:00+07:00') });
  const titles = evOf(r).map(i => i.title).sort();
  assert.deepEqual(titles, ['Artisan\'s Search', 'Back to Solaris', 'Beyond the Waves: Land of Xuanfang', 'Cubie Wars', 'Dreams in the Capsule', 'Echo Erase', 'Gifts of Singing Drizzle', 'Gifts of Waking Moon', 'Waking Moon Fishing'].sort());
  assert.equal(by37('Cubie Wars').start, '2026-09-30T10:00:00+07:00');
  assert.equal(by37('Waking Moon Fishing').end, '2026-11-01T08:59:00+07:00'); // "(UTC+8)" 09:59
  assert.equal(r.warn, '');
  function by37(t) { return evOf(r).find(i => i.title === t); }
});

test('eventSections: header and duration variants seen in older notes', () => {
  const text = [
    '[Special Events] [Cubie Wars] Leisure Event', 'desc one', '✦Duration: Version 3.7 Update - 2026-11-11 11:59 (server time)',
    '[Wuthering Exploration] Featured Exploration Event: Fogveil Pagoda', '✦Duration: 2026-09-17 04:00 - 2026-09-29 03:59 (server time)',
    '[Gifts of Bygone Dreams] 7-Day Login Event', '✦Duration✦ Version 3.8 Update - 2026-12-21 03:59 (server time)',
    '[Waking Moon Fishing] Web Event', 'line a', 'line b', '✦Duration: 2026-10-15 10:00 - 2026-11-01 09:59 (UTC+8)',
    '[Maintenance Time & Compensation Details]', '✦Duration: 2026-01-01 - 2026-01-02',
    '✦New Merch✦', '[Orphan] Event', '✦Duration: 2026-01-01 - 2026-01-02',
    '[Convene] Featured Resonator Convene During the event, 5-Star Resonator: Anna',
  ].join('\n');
  const s = eventSections(text);
  assert.deepEqual(s.map(x => [x.name, x.type, x.duration]), [
    ['Cubie Wars', 'Leisure', 'Version 3.7 Update - 2026-11-11 11:59 (server time)'],
    ['Wuthering Exploration', 'Featured Exploration', '2026-09-17 04:00 - 2026-09-29 03:59 (server time)'],
    ['Gifts of Bygone Dreams', '7-Day Login', 'Version 3.8 Update - 2026-12-21 03:59 (server time)'],
    ['Waking Moon Fishing', 'Web', '2026-10-15 10:00 - 2026-11-01 09:59 (UTC+8)'],
  ]);
  assert.equal(s[3].desc, 'line a line b');
  assert.equal(s[0].desc, 'desc one');
});

// Merging with the picture calendar read by the AI step (English names, dates within days)
test('AI calendar read later fills the official Kuro event instead of duplicating it', async () => {
  const r = await crawlKuro({ fetchJson: fakeFetch({ articles: { 6037: EV4 } }), now: NOW });
  const items = JSON.parse(JSON.stringify(r.items));
  const before = items.length;
  const cal = { title: 'Square Up: Game of Fate', start: '2026-12-22T10:00:00+07:00', end: '2027-02-01T10:59:00+07:00', timed: true, rewards: [{ name: 'Astrite', qty: 300 }], summary: 'Tham gia game' };
  const out = applyAiEvents(items, { game: 'ww', ver: '4.0', events: [cal, { title: 'Traces of the Past', start: '2026-12-31T04:00:00+07:00', end: '2027-01-14T03:59:00+07:00', timed: true, rewards: [] }], url: 'https://example.com/cal', by: 'sonnet' });
  assert.deepEqual(out, { added: 0, filled: 1 });
  assert.equal(items.length, before);
  const sq = items.filter(i => /square up/i.test(i.title));
  assert.equal(sq.length, 1);
  assert.equal(sq[0].id, 'ww-ann-6037-ev-square-up-game-of-fate');
  assert.equal(sq[0].reward, 'Astrite ×300');
  assert.equal(sq[0].free, true);
  assert.equal(sq[0].rewardBy, 'sonnet');
  assert.equal(sq[0].start, '2026-12-22T10:00:00+07:00');
  assert.equal(sq[0].end, '2027-02-01T10:59:00+07:00');
  assert.ok(!items.some(i => String(i.id).includes('-cal-')));
});

test('AI calendar item left over from an earlier run is replaced by the official event on merge, reward kept', async () => {
  const r = await crawlKuro({ fetchJson: fakeFetch({ articles: { 6037: EV4 } }), now: NOW });
  const old = [{ id: 'ww-cal-4.0-squareupgameoffate', game: 'ww', kind: 'event', title: 'Square Up: Game of Fate', titleEn: 'Square Up: Game of Fate', start: '2026-12-22T10:00:00+07:00', end: '2027-02-01T10:59:00+07:00', src: 'official', reward: 'Astrite ×300', free: true, rewardBy: 'sonnet' }];
  const out = mergeItems(old, { ww: { ok: true, items: r.items } }, new Date(NOW));
  const sq = out.filter(i => /square up/i.test(i.title));
  assert.equal(sq.length, 1);
  assert.equal(sq[0].id, 'ww-ann-6037-ev-square-up-game-of-fate');
  assert.equal(sq[0].reward, 'Astrite ×300');
});

test('events: the next version\'s notes published early do not remove the running events of this version', async () => {
  const menu = [
    { articleId: 6200, createTime: '2027-01-30 10:00:00', articleTitle: 'Patch Notes for Version 4.1: Next' },
    { articleId: 6037, createTime: '2026-12-21 10:00:00', articleTitle: 'Patch Notes for Version 4.0: Homebound' },
  ];
  const next = '✦Maintenance Time: 2027-02-02 04:00 - 2027-02-02 11:00 (UTC+8)\n[Next Party] Login Event\n✦Duration: Version 4.1 Update - 2027-03-10 03:59 (server time)';
  const now = '[Old Party] Login Event\n✦Duration: 2026-12-31 04:00 - 2027-02-01 03:59 (server time)\n[Never Dated] Leisure Event\n✦Duration: to be announced';
  const html = t => t.split('\n').map(l => `<p>${l}</p>`).join('');
  const r = await crawlKuro({ now: Date.parse('2027-01-31T00:00:00Z'), fetchJson: async u => /ArticleMenu/.test(u) ? menu : { articleContent: html(/6200/.test(u) ? next : now) } });
  assert.deepEqual(evOf(r).map(i => i.title).sort(), ['Next Party', 'Old Party']);
  assert.equal(r.warn, '');
});

test('eventSections: a Duration belongs only to the section it closes', () => {
  const r = eventSections('[A] Leisure Event\ntext\n✦Duration: 2026-12-31 04:00 - 2027-01-14 03:59 (server time)\nBlooms for the Shadow\n✦Duration: Permanently available');
  assert.deepEqual(r.map(s => [s.name, /2026-12-31/.test(s.duration)]), [['A', true]]);
});
