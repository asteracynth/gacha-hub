import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { parseIdvNewsList, parsePeriod, extractIdvEvents, articleLines, buildIdvOfficial } from '../../crawler/sources/idv-official.mjs';
import { sourceWarning, gameHealth } from '../../crawler/lib/health.mjs';
import { isoVN } from '../../crawler/lib/util.mjs';

const fx = n => readFileSync(new URL(`../fixtures/${n}`, import.meta.url), 'utf8');
const NOW = new Date('2026-12-19T12:00:00+07:00');

test('news list: real saved page gives posts newest first with dates', () => {
  const list = parseIdvNewsList(fx('idv-news-list.html'));
  assert.ok(list.length >= 8);
  assert.equal(list[0].date, '2026-12-17');
  assert.match(list[0].url, /^https:\/\/idv\.163\.com\/en\/news\/announcement\/20261217\//);
  assert.equal(list[0].title, 'Maintenance Update on December 17');
  assert.ok(list.every((p, i) => !i || list[i - 1].date >= p.date));
});

test('parsePeriod: after/before maintenance, explicit times, date only', () => {
  const p = parsePeriod('December 17, 2026 (after maintenance) - January 6, 2027, 23:59');
  assert.equal(isoVN(p.start), '2026-12-17T10:00:00+07:00'); // 11:00 UTC+8
  assert.equal(isoVN(p.end), '2027-01-06T22:59:00+07:00');
  const q = parsePeriod('December 17, 2026 (after maintenance) - January 28, 2027 (before maintenance)');
  assert.equal(isoVN(q.end), '2027-01-28T07:00:00+07:00');
  const c = parsePeriod('December 21, 2026, 00:00 - December 21, 2026, 23:59');
  assert.equal(isoVN(c.start), '2026-12-20T23:00:00+07:00');
  assert.equal(parsePeriod('December 17, 2026'), null); // one date is not a period
  assert.equal(parsePeriod('soon'), null);
});

test('real 17 Dec post: running events are extracted with titles and periods', () => {
  const ev = extractIdvEvents(articleLines(fx('idv-announcement-20261217.html')));
  const by = t => ev.find(e => e.title === t);
  assert.ok(by('Magical Christmas Adventure'));
  assert.equal(isoVN(by('Magical Christmas Adventure').end), '2027-01-06T22:59:00+07:00');
  assert.ok(by('“Yuletide Nocturne” Public Map'));
  assert.ok(ev.some(e => /Yuletide Gift Hunt/.test(e.title)));
  assert.ok(ev.some(e => /IJL Fall Tournament Finals/.test(e.title)));
  // three Character Day entries share one heading: told apart by the character name
  const cd = ev.filter(e => /^Character Day/.test(e.title));
  assert.equal(cd.length, 3);
  assert.equal(new Set(cd.map(e => e.title)).size, 3);
  assert.ok(cd.some(e => /Emma Woods/.test(e.title)));
  // shop availability / discount lines are not events
  assert.ok(!ev.some(e => /Package|Costume/i.test(e.title)));
  assert.ok(ev.every(e => e.title && e.end > e.start));
});

test('buildIdvOfficial: feed items + news articles, expired and far-future dropped, newest post wins', () => {
  const html = fx('idv-announcement-20261217.html');
  const posts = [{ url: 'https://idv.163.com/en/news/announcement/20261217/35288_1323143.html', date: '2026-12-17', html }, { url: 'https://example.invalid/older', date: '2026-12-10', html }];
  const r = buildIdvOfficial(posts, NOW);
  assert.ok(r.items.length >= 6);
  assert.ok(r.items.every(i => i.game === 'idv' && i.kind === 'event' && i.src === 'official' && i.url.includes('1323143')));
  assert.equal(new Set(r.items.map(i => i.id)).size, r.items.length);
  assert.equal(r.articles.length, r.items.length);
  assert.ok(r.articles.every(a => a.game === 'idv' && a.title && a.text && a.date && a.url));
  // Character Day of 21 Dec has not passed yet at NOW; a clock after January removes everything
  assert.ok(r.items.some(i => /Character Day/.test(i.title)));
  assert.equal(buildIdvOfficial(posts, new Date('2027-03-01T00:00:00+07:00')).items.length, 0);
  assert.equal(buildIdvOfficial(posts, new Date('2026-06-01T00:00:00+07:00')).items.length, 0); // > 120 days ahead
});

test('health: a source that returns 0 items or sets warn is not ok', () => {
  assert.equal(sourceWarning({ items: [{ id: 'a' }] }), '');
  assert.equal(sourceWarning({ items: [], note: 'x' }), ''); // needs the per-source expectsItems flag
    assert.equal(sourceWarning({ codes: [] }), ''); // code-only sources may legitimately be empty
  assert.equal(sourceWarning({ items: [{ id: 'a' }], warn: 'không thấy event nào' }), 'không thấy event nào');
  assert.ok(sourceWarning(null));
  assert.equal(gameHealth({ ok: ['A'], bad: [], warned: [] }).status, 'ok');
  const w = gameHealth({ ok: ['A'], bad: [], warned: [{ name: 'A', msg: '0 event' }] });
  assert.equal(w.status, 'warn');
  assert.match(w.note, /A \(0 event\)/);
  assert.equal(gameHealth({ ok: [], bad: ['A'] }).status, 'error');
  assert.equal(gameHealth({ ok: ['A'], bad: ['B'] }).status, 'warn');
});

import { pickNews } from '../../crawler/sources/news.mjs';
import { sameEvent } from '../../crawler/sources/idv.mjs';
import { covers } from '../../crawler/merge.mjs';

test('articles carry tag event and pickNews keeps a valid incoming tag', () => {
  const r = buildIdvOfficial([{ url: 'https://idv.163.com/en/news/announcement/20261217/x.html', date: '2026-12-17', html: fx('idv-announcement-20261217.html') }], NOW);
  assert.ok(r.articles.every(a => a.tag === 'event'));
  const picked = pickNews(r.articles, { now: NOW });
  assert.ok(picked.length > 0 && picked.every(n => n.tag === 'event'));
  assert.notEqual(pickNews([{ ...r.articles[0], id: 'z', tag: 'bogus' }], { now: NOW })[0]?.tag, 'bogus');
});

test('wiki and official copies of one event are the same event (dates within a day + shared keyword)', () => {
  const o = { title: 'Magical Christmas Adventure', start: '2026-12-17T10:00:00+07:00', end: '2027-01-06T22:59:00+07:00' };
  assert.ok(sameEvent({ title: 'Christmas Adventure', start: '2026-12-17T00:00:00+07:00', end: '2027-01-06T23:59:00+07:00' }, o));
  assert.ok(!sameEvent({ title: 'Christmas Adventure', start: '2026-12-01T00:00:00+07:00', end: '2027-01-06T23:59:00+07:00' }, o));
  assert.ok(!sameEvent({ title: 'Halloween', start: o.start, end: o.end }, o));
  assert.ok(sameEvent({ title: 'Magical  Christmas Adventure!', start: '2026-01-01', end: '2026-02-01' }, o));
});

test('health: expectsItems flag, floating items count, articles do not hide an empty calendar', () => {
  assert.match(sourceWarning({ items: [], articles: [{ id: 'a' }] }, { expectsItems: true }), /0 mục/);
  assert.equal(sourceWarning({ items: [], floating: [{ id: 'f' }] }, { expectsItems: true }), '');
  assert.equal(sourceWarning({ items: [] }), ''); // no flag: not judged
  assert.equal(sourceWarning({ items: [{ id: 'a' }] }, { expectsItems: true }), '');
});

test('parsePeriod: "After maintenance on" prefix and first date without year', () => {
  const a = parsePeriod('After maintenance on December 17, 2026 - January 6, 2027, 23:59');
  assert.equal(isoVN(a.start), '2026-12-17T10:00:00+07:00');
  const b = parsePeriod('December 28 - January 6, 2027');
  assert.equal(isoVN(b.start), '2026-12-27T23:00:00+07:00');
  assert.equal(isoVN(b.end), '2027-01-06T22:59:00+07:00');
  const c = parsePeriod('December 17 (after maintenance) - December 28, 2026');
  assert.equal(isoVN(c.start), '2026-12-17T10:00:00+07:00');
  assert.equal(isoVN(parsePeriod('January 2 - January 9', 2027).end), '2027-01-09T22:59:00+07:00');
});

test('title/desc extraction: description after the period, Label: value is not a heading, single Character Day named', () => {
  const lines = ['Some long intro sentence that is definitely a full description of the previous thing, over eighty characters long.', 'Winter Quest', 'Event Period: December 17, 2026 - December 20, 2026', 'Players can explore the snowy manor and earn rewards during this limited quest.',
    'Character Day', 'Kreacher Pierce’s (Priestess) Character Day is here!', 'Note: something', 'Event Period: December 24, 2026 - December 24, 2026'];
  const ev = extractIdvEvents(lines, { year: 2026 });
  assert.equal(ev[0].title, 'Winter Quest');
  assert.match(ev[0].desc, /snowy manor/);
  assert.equal(ev[1].title, 'Character Day (Kreacher Pierce)');
});

test('merge: idv-off ids count as crawler ids so stale official events are replaced, not kept', () => {
  const n = { game: 'idv', kind: 'event', title: 'Magical Christmas Adventure', start: '2026-12-17T10:00:00+07:00', end: '2027-01-06T22:59:00+07:00' };
  assert.ok(covers(n, { ...n, id: 'idv-off-x' }));
});
