import test from 'node:test';
import assert from 'node:assert/strict';
import { detectOfficialCharacterArticles, upcomingFromArticles, crawlUpcoming } from '../../crawler/sources/upcoming.mjs';
import { parseProfileCard, pickCardImage } from '../../crawler/lib/profile-card.mjs';
import { imageRank, isFinalImage, betterImage, RANK } from '../../crawler/lib/img-rank.mjs';
import { findPortrait, pickWikiTitle } from '../../crawler/sources/wiki-images.mjs';
import { crawlHoyolab } from '../../crawler/sources/hoyolab.mjs';
import { mergeUpcoming } from '../../crawler/merge.mjs';

const NOW = new Date('2026-12-24T12:00:00+07:00');
const PINGMO_EN = `Walk the Earth and Map the Stars

Pingmo has arrived in Teyvat, a traveler of the moon and the road.

◆ Name: Pingmo
◆ Title: Moonlight Reflects the Heart
◆ Streetward Rambler
◆ Vision: Hydro
◆ Constellation: Vas Ambrosiae`;
const PINGMO_VI = `Lang Thang Trần Thế, Sao Trời Ngân Ca

Pingmo đã đến Teyvat.

◆ Tên: Pingmo
◆ Danh Hiệu: Ánh Trăng Tỏ Lòng
◆ Ca Trần Lãng Thị Chân Quân
◆ Vision: Thủy
◆ Cung Mệnh: Cung Cam Lộ Bình`;
const QINGPING_EN = `Cares Forgotten Amidst the Board

◆ Name: Qingping
◆ Title: Decisive Match
◆ Master of the Zhulu School
◆ Vision: Cryo
◆ Constellation: Vulpes Lignea`;
const CARD_FULL = { url: 'https://upload-os-bbs.hoyolab.com/card.jpg', width: 1500, height: 1500 };
const COVER = { url: 'https://upload-os-bbs.hoyolab.com/cover.jpg', width: 1200, height: 675 };

const post = (id, title, text, extra = {}) => ({
  id: `gi-post-${id}`, game: 'gi', title, viTitle: '', text, url: `https://www.hoyolab.com/article/${id}`,
  date: '2026-12-22T10:00:00+07:00', source: 'HoYoLAB', img: COVER.url, ...extra
});
const pingmoArticle = () => post('47903316', 'Walk the Earth and Map the Stars', PINGMO_EN, { viTitle: 'Lang Thang Trần Thế, Sao Trời Ngân Ca', viText: PINGMO_VI, cardImg: CARD_FULL.url });

test('profile card: real EN and VI posts give the name and element', () => {
  assert.deepEqual(parseProfileCard(PINGMO_EN), { name: 'Pingmo', element: 'Hydro' });
  assert.deepEqual(parseProfileCard(PINGMO_VI), { name: 'Pingmo', element: 'Hydro' });
  assert.deepEqual(parseProfileCard(QINGPING_EN), { name: 'Qingping', element: 'Cryo' });
});

test('profile card: a Name line without Vision or Constellation, or a normal event post, is not a card', () => {
  assert.equal(parseProfileCard('Event Name: Spring Festival\nRewards: 100 primogems'), null);
  assert.equal(parseProfileCard('◆ Name: Spring Festival\n◆ Date: 12/22'), null);
  assert.equal(parseProfileCard('Name: Lantern Rite\nVision: none'), null);
});

test('profile card: Vietnamese element words map to English', () => {
  assert.equal(parseProfileCard('◆ Tên: Nicole\n◆ Vision: Lôi').element, 'Electro');
  assert.equal(parseProfileCard('◆ Tên: Ganyu\n◆ Vision: Băng').element, 'Cryo');
});

test('detection: the profile card gives the name, method/signal text, confirmed playable, element; no AI needed', () => {
  const { detections } = detectOfficialCharacterArticles([pingmoArticle()], { now: NOW });
  assert.equal(detections.length, 1);
  const d = detections[0];
  assert.deepEqual(d.names, ['Pingmo']);
  assert.equal(d.method, 'text');
  assert.equal(d.signal, 'text');
  assert.equal(d.confirmedPlayable, true);
  assert.equal(d.element, 'Hydro');
});

test('an old empty AI cache entry does not hide the profile card', async () => {
  const aiCache = { 'offchar:gi:gi-post-47903316': { at: '2026-12-22T17:33:28.004Z', names: [], playable: null } };
  let asked = 0;
  const res = await crawlUpcoming({
    articles: [pingmoArticle()], items: [], wikiEnabled: false, wikiResult: { upcoming: [], rawNamesByGame: new Map(), errors: [] },
    aiCache, aiEnabled: true, aiReady: () => true, ask: async () => { asked++; return { data: { posts: [] } }; }, now: NOW
  });
  assert.equal(asked, 0);
  const rec = res.upcoming.find(u => u.name === 'Pingmo');
  assert.ok(rec, 'Pingmo recognised');
  assert.equal(rec.status, 'official');
  assert.equal(rec.imgFile, 'OfficialCard');
  assert.equal(rec.imgSrc, CARD_FULL.url);
  assert.equal(rec.element, 'Hydro');
});

test('official card is used as the picture (not the landscape cover)', () => {
  const recs = upcomingFromArticles([pingmoArticle()], { now: NOW });
  assert.equal(recs[0].imgFile, 'OfficialCard');
  assert.equal(recs[0].imgSrc, CARD_FULL.url);
  const coverOnly = upcomingFromArticles([post('1', 'Version 5.0 Special Program', '', { img: COVER.url })], { now: NOW });
  assert.equal(coverOnly.length, 0, 'an event post is not a character');
});

test('normal event post containing "Name:" is not matched', () => {
  const ev = post('5', 'Version 6.1 Event Details', 'Name: Lantern Rite\nDuration: 12/20 - 01/05\nVision: none', { img: COVER.url });
  assert.equal(upcomingFromArticles([ev], { now: NOW }).length, 0);
});

test('ranking: full art > official card > card > ArticleCard/other > NPC/unknown', () => {
  const r = rec => imageRank(rec);
  assert.equal(r({ imgSrc: 'x', imgFile: 'File:Qingping Full Wish.png' }), RANK.FULL);
  assert.equal(r({ imgSrc: 'x', imgFile: 'OfficialCard' }), RANK.OFFICIAL);
  assert.equal(r({ imgSrc: 'x', imgFile: 'nanoka-character-card.png' }), RANK.OFFICIAL);
  assert.equal(r({ imgSrc: 'x', imgFile: 'File:Character Dainsleif Card.png' }), RANK.CARD);
  assert.equal(r({ imgSrc: 'x', imgFile: 'ArticleCard' }), RANK.ARTICLE);
  assert.equal(r({ imgSrc: 'x', imgFile: 'File:Innominate Negative Berta III.png' }), RANK.OTHER);
  assert.equal(r({ imgSrc: 'https://static.wikia.nocookie.net/gensin-impact/images/b/b2/NPC_Madame_Ping.png', imgFile: 'File:NPC Madame Ping.png' }), RANK.NONE);
  assert.equal(r({ imgSrc: 'x', imgFile: null }), RANK.OTHER); // lead picture of its own page
  assert.equal(r({ imgSrc: 'x', imgFile: 'File:NPC The Other Trailblazer (F).png' }), RANK.NONE);
  assert.equal(r({}), RANK.NONE);
  assert.equal(isFinalImage({ imgSrc: 'x', imgFile: 'OfficialCard' }), true);
  assert.equal(isFinalImage({ imgSrc: 'x', imgFile: 'ArticleCard' }), false);
  assert.equal(isFinalImage({ imgSrc: 'x', imgFile: null }), false);
});

test('betterImage never replaces by an equal or worse picture', () => {
  const card = { imgSrc: 'card', imgFile: 'OfficialCard' };
  const npc = { imgSrc: 'npc', imgFile: 'File:NPC_Madame_Ping.png' };
  assert.equal(betterImage(card, npc), 'prev');
  assert.equal(betterImage(card, { imgSrc: 'o', imgFile: 'OfficialCard' }), 'prev');
  assert.equal(betterImage(npc, card), 'inc');
  assert.equal(betterImage({}, npc), 'inc');
  assert.equal(betterImage(card, {}), 'prev');
});

test('pickCardImage: near-square, at least 900 px wide; the cover is not picked', () => {
  assert.equal(pickCardImage([COVER, CARD_FULL, { url: 'https://u/tall.jpg', width: 750, height: 1800 }]), CARD_FULL.url);
  assert.equal(pickCardImage([COVER]), null);
});

// Stored entries as they are in feed.json: a datamine NPC picture, status beta/official mismatch.
const storedPingmo = () => ({
  id: 'gi-up-pingmo', game: 'gi', name: 'Pingmo', status: 'beta', src: 'wiki', sourceName: 'Genshin Impact Wiki',
  sources: ['nanoka', 'Genshin Impact Wiki'], url: 'https://genshin-impact.fandom.com/wiki/Pingmo',
  when: 'Sắp ra mắt', note: 'Theo dữ liệu beta', firstSeen: '2026-12-17T19:32:00+07:00', updatedAt: '2026-12-24T14:22:00+07:00',
  rarity: '5★', element: 'Hydro', weapon: 'Polearm', portraitV: 4,
  imgSrc: 'https://static.wikia.nocookie.net/gensin-impact/images/b/b2/NPC_Madame_Ping.png/revision/latest?cb=1',
  referer: 'https://genshin-impact.fandom.com/', wiki: 'https://genshin-impact.fandom.com/wiki/Madame_Ping', imgFile: null,
  img: 'img/gi/de8b5360378a87.webp', face: 'img/gi/905272c1897e29.webp', aliases: ['Madame Ping'], npcBefore: true
});

test('mergeUpcoming heals a stored NPC entry: official, id and firstSeen kept, aliases kept, old local picture gone', () => {
  const inc = upcomingFromArticles([pingmoArticle()], { now: NOW });
  const out = mergeUpcoming([storedPingmo()], inc, { due: ['gi'], now: NOW });
  const p = out.find(u => u.name === 'Pingmo');
  assert.equal(p.status, 'official');
  assert.equal(p.id, 'gi-up-pingmo');
  assert.equal(p.firstSeen, '2026-12-17T19:32:00+07:00');
  assert.ok(p.aliases.includes('Madame Ping'));
  assert.equal(p.imgSrc, CARD_FULL.url);
  assert.equal(p.imgFile, 'OfficialCard');
  assert.equal(p.img, undefined);
  assert.equal(p.face, undefined);
  assert.equal(p.wiki, undefined);
  assert.equal(p.referer, undefined);
});

test('an official card is not overwritten by an NPC picture', () => {
  const prev = { ...storedPingmo(), status: 'official', src: 'official', imgSrc: CARD_FULL.url, imgFile: 'OfficialCard', img: 'img/gi/card.webp', referer: undefined, wiki: undefined };
  const inc = { ...storedPingmo(), status: 'official', src: 'official', sources: ['HoYoLAB'], imgFile: 'File:NPC_Madame_Ping.png', imgSrc: 'https://x/NPC_Madame_Ping.png', img: 'img/gi/npc.webp' };
  const out = mergeUpcoming([prev], [inc], { due: ['gi'], now: NOW });
  assert.equal(out[0].imgSrc, CARD_FULL.url);
  assert.equal(out[0].imgFile, 'OfficialCard');
  assert.equal(out[0].img, 'img/gi/card.webp');
});

test('an official card is replaced by a full art picture, with its referer, file and page; the old local copy goes', () => {
  const prev = { ...storedPingmo(), status: 'official', src: 'official', imgSrc: CARD_FULL.url, imgFile: 'OfficialCard', img: 'img/gi/card.webp', face: 'img/gi/face.webp', referer: undefined, wiki: undefined };
  const inc = { ...storedPingmo(), status: 'beta', src: 'wiki', imgFile: 'File:Pingmo Full Wish.png', imgSrc: 'https://static/Pingmo_Full_Wish.png', referer: 'https://genshin-impact.fandom.com/', wiki: 'https://genshin-impact.fandom.com/wiki/Pingmo', img: 'img/gi/wish.webp', face: undefined };
  const out = mergeUpcoming([prev], [inc], { due: ['gi'], now: NOW });
  assert.equal(out[0].imgFile, 'File:Pingmo Full Wish.png');
  assert.equal(out[0].imgSrc, 'https://static/Pingmo_Full_Wish.png');
  assert.equal(out[0].referer, 'https://genshin-impact.fandom.com/');
  assert.equal(out[0].wiki, 'https://genshin-impact.fandom.com/wiki/Pingmo');
  assert.equal(out[0].img, 'img/gi/wish.webp');
  assert.equal(out[0].face, undefined);
});

test('findPortrait: a search without the name as title gives null (Qingping -> Jincui)', async () => {
  const calls = [];
  const fetchJson = async url => {
    calls.push(url);
    if (/opensearch/.test(url)) return ['Qingping', ['Jincui'], [''], ['https://genshin-impact.fandom.com/wiki/Jincui']];
    throw new Error('no other call expected');
  };
  assert.equal(await findPortrait('gi', 'Qingping', { fetchJson }), null);
  assert.equal(calls.length, 1);
});

test('findPortrait: a title that starts with the name as a whole word is accepted; a longer word is not', () => {
  assert.equal(pickWikiTitle(['Pingmo Ex', 'Madame Ping'], 'Pingmo'), 'Pingmo Ex');
  assert.equal(pickWikiTitle(['Pingmox'], 'Pingmo'), null);
  assert.equal(pickWikiTitle(['Jincui', 'Qingping'], 'Qingping'), 'Qingping');
  assert.equal(pickWikiTitle(['Firefly • Afterflare'], 'Firefly'), 'Firefly • Afterflare');
});

test('findPortrait: a full-art file of the right page is returned with its page and referer', async () => {
  const fetchJson = async url => {
    if (/opensearch/.test(url)) return ['Pingmo', ['Pingmo'], [''], ['x']];
    if (/prop=images/.test(url)) return { query: { pages: { 1: { images: [{ title: 'File:Pingmo Full Wish.png' }, { title: 'File:Pingmo Icon.png' }] } } } };
    if (/prop=imageinfo/.test(url)) return { query: { pages: { 1: { imageinfo: [{ url: 'https://static/Pingmo_Full_Wish.png' }] } } } };
    throw new Error('unexpected ' + url);
  };
  const f = await findPortrait('gi', 'Pingmo', { fetchJson });
  assert.equal(f.src, 'https://static/Pingmo_Full_Wish.png');
  assert.equal(f.file, 'File:Pingmo Full Wish.png');
  assert.equal(f.referer, 'https://genshin-impact.fandom.com/');
  assert.equal(imageRank({ imgSrc: f.src, imgFile: f.file }), RANK.FULL);
});

test('crawlHoyolab reads once more a seen post listed in retryText (its list description was already there)', async () => {
  const listed = (id, subject) => ({ post: { post_id: id, subject, created_at: Date.parse('2026-12-22T10:00:00+07:00') / 1000, desc: 'Một đoạn mô tả đủ dài để không cần đọc lại bài này' }, cover_list: [{ url: COVER.url }], image_list: [] });
  const body = text => ({ content: '', structured_content: JSON.stringify([{ insert: text + '\n' }]), desc: '' });
  const fetchJson = async (url, opts = {}) => {
    if (/getNewsList/.test(url)) {
      const type = +(url.match(/type=(\d)/) || [])[1];
      const vi = /vi-vn/.test(opts.headers?.['x-rpc-language'] || '');
      if (type !== 1) return { retcode: 0, data: { list: [] } };
      return { retcode: 0, data: { list: [listed('47903316', vi ? 'Lang Thang Trần Thế, Sao Trời Ngân Ca' : 'Walk the Earth and Map the Stars')] } };
    }
    if (/search/.test(url)) return { retcode: 0, data: { list: [] } };
    if (/getPostFull/.test(url)) {
      const vi = /vi-vn/.test(opts.headers?.['x-rpc-language'] || '');
      return { retcode: 0, data: { post: { post: { ...body(vi ? PINGMO_VI : PINGMO_EN) }, image_list: [{ url: CARD_FULL.url, width: 1500, height: 1500 }, { url: COVER.url, width: 1200, height: 675 }] } } };
    }
    throw new Error('unexpected ' + url);
  };
  const seen = new Set(['47903316']);
  const without = await crawlHoyolab('gi', { seen, fetchJson, now: NOW.getTime() });
  assert.equal(without.articles[0].text.includes('◆ Name: Pingmo'), false, 'seen post with a description is not read again');
  const withRetry = await crawlHoyolab('gi', { seen, retryText: new Set(['47903316']), fetchJson, now: NOW.getTime() });
  const a = withRetry.articles.find(x => x.id === 'gi-post-47903316');
  assert.ok(a.text.includes('◆ Name: Pingmo'));
  assert.equal(a.cardImg, CARD_FULL.url);
  assert.deepEqual(withRetry.textRetried, ['47903316']);
});

test('review fixes: own lead picture is not an NPC picture, two cards are left alone, NPC wiki link does not leak', async () => {
  const { imageRank: rank, isFinalImage: final, RANK: R } = await import('../../crawler/lib/img-rank.mjs');
  const { parseProfileCard: parse } = await import('../../crawler/lib/profile-card.mjs');
  const { mergeUpcoming: merge } = await import('../../crawler/merge.mjs');
  const lead = { imgSrc: 'https://static.wikia.nocookie.net/x/Char.png', imgFile: null };
  assert.equal(rank(lead), R.OTHER);
  assert.equal(final(lead), false);
  assert.equal(rank({ imgSrc: 'https://static.wikia.nocookie.net/x/NPC_Jincui.png', imgFile: null }), R.NONE);
  assert.equal(parse('◆ Name: Aa\n◆ Constellation: X\n◆ Name: Bb\n◆ Vision: Pyro'), null);
  const base = { game: 'gi', name: 'Pingmo', id: 'gi-up-pingmo', firstSeen: '2026-12-17T19:32:00+07:00', updatedAt: '2026-12-24T14:00:00+07:00' };
  const [u] = merge([{ ...base, status: 'official', src: 'official', imgSrc: 'https://upload-os-bbs.hoyolab.com/a.jpg', imgFile: 'OfficialCard' }],
    [{ ...base, status: 'beta', src: 'wiki', imgSrc: 'https://static.wikia.nocookie.net/x/NPC_Madame_Ping.png', imgFile: null, wiki: 'https://genshin-impact.fandom.com/wiki/Madame_Ping' }],
    { due: new Set(['gi']), items: [], released: new Map(), crawledArticles: new Map(), now: new Date('2026-12-24T07:00:00Z') });
  assert.deepEqual([u.imgFile, u.wiki], ['OfficialCard', undefined]);
});
