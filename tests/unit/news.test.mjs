import test from 'node:test';
import assert from 'node:assert/strict';
import {
  NEWS_TAGS,
  NEWS_MAX_ITEMS,
  NEWS_MAX_AGE_DAYS,
  normalizeNewsTitle,
  classifyNews,
  excerptSummary,
  pickNews,
  mergeNews
} from '../../crawler/sources/news.mjs';
import { summarizeNews } from '../../crawler/ai/summarize.mjs';
import { findInternalKeys } from '../../crawler/lib/util.mjs';

const NOW = new Date('2026-12-17T12:00:00+07:00');
const daysAgo = d => new Date(+NOW - d * 864e5).toISOString();

const makeArticle = (overrides = {}) => ({
  id: 'gi-post-1',
  game: 'gi',
  title: 'Version 7.3 Update Details',
  text: 'Version 7.3 brings a brand new region, main story quests, and fresh challenges for Travelers to explore.',
  img: 'https://example.com/cover.jpg',
  url: 'https://www.hoyolab.com/article/1',
  date: daysAgo(1),
  source: 'HoYoLAB',
  ...overrides
});

test('classifyNews keeps noteworthy titles and assigns fixed tags', () => {
  const cases = [
    ['Version 7.3 Trailer: Song of the Welkin Moon', 'media'],
    ['Phiên Bản 7.3 PV: Ánh Trăng', 'media'],
    ['Character Teaser - Skirk: The Abyss', 'media'],
    ['Character Demo - Astra Yao', 'media'],
    ['Resonator Combat Showcase | Camellya', 'media'],
    ['Animated Short: The Road Not Taken', 'media'],
    ['EP: White Night | Honkai: Star Rail', 'media'],
    ['Extraterrestrial Satellite Communication | Castorice', 'character'],
    ['Character Introduction: Skirk', 'character'],
    ['Giới Thiệu Nhân Vật — Yixuan', 'character'],
    ['Agent Record | Evelyn', 'character'],
    ['Resonator Profile | Zani', 'character'],
    ['Zenless Zone Zero Agent Preview: Yixuan', 'character'],
    ['Introducing Mavuika', 'character'],
    ['Honkai: Star Rail New Characters: Phainon, Cyrene', 'character'],
    ['Mavuika: Night-Igniting Flame', 'character'],
    ['Character Reveal: Cyrene', 'character'],
    ['Drip: New 5-Star Resonator Brant', 'character'],
    ['Version 3.4 Event Warp: Phase I', 'event'],
    ['[Version 3.8 Featured Resonator Convene: Phase I]', 'event'],
    ['Event Wish "Reign of Serenity"', 'event'],
    ['Signal Search: Exclusive Channel', 'event'],
    ['Version 7.3 Update Details', 'update'],
    ['Patch Notes for Wuthering Waves Version 3.8', 'update'],
    ['Teamfight Tactics patch 16.4', 'update'],
    ['Version 7.3 Special Program Preview', 'update'],
    ['Zenless Zone Zero Version 3.4 Special Program | Intel Report', 'update'],
    ['Livestream Phiên Bản 4.8: Chi Tiết Cập Nhật', 'update'],
    ['TFT Set 17 Overview', 'update'],
    ['Developers Discussion - 12/10', 'dev'],
    ['Dev Notes: Echo System Optimization', 'dev'],
    ['Voice of the Galaxy | Developer Radio', 'dev'],
    ['Nhật Ký Phát Triển: Tối Ưu Hóa Hệ Thống', 'dev'],
    ['Version 7.3 Event Calendar', 'event'],
    ['Upcoming Events in Wuthering Waves Version 3.8', 'event'],
    ['Chi Tiết Sự Kiện Mùa Đông', 'event'],
    ['Genshin Impact 6th Anniversary Concert', 'news'],
    ['Wuthering Waves x Persona Collab Announcement', 'news'],
    ['Petit Planet Global Launch Roadmap', 'news']
  ];
  for (const [title, expectedTag] of cases) {
    const res = classifyNews({ title });
    assert.equal(res.keep, true, `expected keep for "${title}"`);
    assert.equal(res.tag, expectedTag, `expected tag "${expectedTag}" for "${title}", got "${res.tag}"`);
    assert.ok(NEWS_TAGS.includes(res.tag));
  }
});

test('classifyNews uses deny-list and keeps unusual but valid titles as news', () => {
  const unusualValid = [
    'PlayStation 5 Pro Enhanced Support Arrives for Teyvat',
    'Wuthering Waves Steam Launch & Cross-Progression Details',
    'HoYoFair 2026 Music Symphony World Tour',
    'New Cloud Gaming Regions Expanding to Southeast Asia',
    'Identity V x Sanrio Crossover Returns This Winter',
    'Teyvat Chapter Storyline Arc: Snezhnaya Unveiled at Expo',
    'TFT Tactician Crown Global Finals Schedule',
    'Genshin Impact Wins Best Ongoing Game at The Game Awards',
    'Kuro Games Opens New Studio for Future Expansions',
    'Official Soundtrack Album: Echoes of Amphoreus',
    'Cốt truyện chương mới tại Amphoreus chính thức mở màn',
    'Chế độ chơi co-op mới của Petit Planet sắp ra mắt'
  ];
  for (const title of unusualValid) {
    const res = classifyNews({ title });
    assert.equal(res.keep, true, `expected keep for "${title}"`);
    assert.equal(res.tag, 'news', `expected fallback tag "news" for "${title}", got "${res.tag}"`);
  }
});

test('classifyNews excludes giveaways, surveys, maintenance, tech issues, wallpapers, downloadables and fluff', () => {
  const dropTitles = [
    'The Version 7.3 Event Calendar exclusive wallpaper is now available!',
    'Version 7.3 Update Maintenance Notice',
    'Thông báo bảo trì cập nhật Phiên Bản 7.3',
    'Known Issues & Bug Fixes Update',
    'Khắc phục lỗi kỹ thuật và đền bù Nguyên Thạch',
    'Version 3.4 Player Survey',
    'Phiếu khảo sát trải nghiệm Phiên Bản 7.3',
    'Character Teaser Giveaway: Share to Win Primogems!',
    'Sự kiện thảo luận nhận quà: Tặng quà ảnh nền',
    'Free Stickers & Avatar Frame Download',
    'Quà tải về: Bộ hình nền & khung avatar mới',
    'HoYoLAB Daily Check-In Bonus',
    'Recommended Devices & System Requirements',
    'Limited-Time Supply Packs & Gift Packs',
    'Account Ban & Anti-Cheat Violation Notice',
    'Happy Birthday, Furina!',
    'Chúc mừng sinh nhật Nahida!'
  ];
  for (const title of dropTitles) {
    const res = classifyNews({ title });
    assert.equal(res.keep, false, `expected drop for "${title}", got tag "${res.tag}"`);
  }
});

test('pickNews deduplicates normalized titles per game, validates urls/games, and keeps clean schema', () => {
  const articles = [
    makeArticle({ id: 'gi-post-10', title: 'Version 7.3 Update Details', date: daysAgo(1) }),
    makeArticle({ id: 'gi-ann-11', title: '"Version 7.3 Update Details"!', date: daysAgo(2) }),
    makeArticle({ id: 'gi-post-12', title: 'Phiên Bản 7.3: Chi Tiết Cập Nhật', date: daysAgo(1) }),
    makeArticle({ id: 'gi-post-13', title: 'phien ban 7.3 chi tiet cap nhat', date: daysAgo(2) }),
    makeArticle({ id: 'hsr-post-1', game: 'hsr', title: 'Version 3.4 Special Program', url: 'https://www.hoyolab.com/article/20', date: daysAgo(1) }),
    makeArticle({ id: 'zzz-post-1', game: 'zzz', title: 'Version 3.4 Special Program', url: 'https://www.hoyolab.com/article/21', date: daysAgo(1) }),
    makeArticle({ id: 'gi-ann-nourl', title: 'Version 7.3 Trailer', url: '' }),
    makeArticle({ id: 'bad-game', game: 'unknown', title: 'Version 7.3 Trailer', url: 'https://example.com/x' }),
    makeArticle({ id: 'gi-vi-1', title: 'Version 7.3 Trailer: Song of the Moon', viTitle: 'Trailer Phiên Bản 7.3: Khúc Ca Ánh Trăng', url: 'https://www.hoyolab.com/article/22', date: daysAgo(1) })
  ];
  const picked = pickNews(articles, { now: NOW });
  assert.equal(picked.filter(x => normalizeNewsTitle(x.title) === 'version 7 3 update details').length, 1);
  assert.equal(picked.filter(x => normalizeNewsTitle(x.title) === 'phien ban 7 3 chi tiet cap nhat').length, 1);
  // Same title across different games is kept
  assert.ok(picked.some(x => x.id === 'hsr-post-1'));
  assert.ok(picked.some(x => x.id === 'zzz-post-1'));
  // Invalid url / unknown game excluded
  assert.ok(!picked.some(x => x.id === 'gi-ann-nourl'));
  assert.ok(!picked.some(x => x.id === 'bad-game'));
  // Vietnamese title preferred when present
  const viItem = picked.find(x => x.id === 'gi-vi-1');
  assert.equal(viItem?.title, 'Trailer Phiên Bản 7.3: Khúc Ca Ánh Trăng');
  assert.equal(viItem?.tag, 'media');
  // No internal '_' keys in output
  assert.deepEqual(findInternalKeys(picked, 'news'), []);
});

test('excerptSummary cuts cleanly at sentence or word boundary and never mid-word', () => {
  assert.equal(excerptSummary('Short news summary.', 100), 'Short news summary.');
  assert.equal(excerptSummary('   https://example.com/a   ', 100), '');

  const twoSentences = 'Phiên bản mới mở khóa vùng đất tuyết phủ rộng lớn. Ngoài ra còn có nhiều nhiệm vụ cốt truyện mới và nhân vật 5 sao.';
  const cutSent = excerptSummary(twoSentences, 70);
  assert.equal(cutSent, 'Phiên bản mới mở khóa vùng đất tuyết phủ rộng lớn.');
  assert.ok(cutSent.length <= 70);

  const longSingle = 'Travelers can explore the brand new frostbound archipelago together with companions and uncover ancient secrets';
  const cutWord = excerptSummary(longSingle, 45);
  assert.ok(cutWord.length <= 45, `length ${cutWord.length} exceeded 45`);
  assert.ok(cutWord.endsWith('…'));
  const withoutEllipsis = cutWord.slice(0, -1);
  // Every word in the truncated result must match the full original word (never cut mid-word)
  const origWords = longSingle.split(' ');
  const cutWords = withoutEllipsis.split(' ');
  assert.deepEqual(cutWords, origWords.slice(0, cutWords.length));
});

test('pickNews enforces 30-day age limit and 60-item maximum cap', () => {
  assert.equal(NEWS_MAX_ITEMS, 60);
  assert.equal(NEWS_MAX_AGE_DAYS, 30);

  const oldArticle = makeArticle({ id: 'gi-old', title: 'Version 7.1 Update Details', date: daysAgo(31) });
  const recentArticle = makeArticle({ id: 'gi-recent', title: 'Version 7.2 Update Details', date: daysAgo(29) });
  const ageRes = pickNews([oldArticle, recentArticle], { now: NOW });
  assert.deepEqual(ageRes.map(x => x.id), ['gi-recent']);

  const many = Array.from({ length: 75 }, (_, idx) => makeArticle({
    id: `gi-post-${idx}`,
    title: `Version 7.${idx} Update Details`,
    url: `https://www.hoyolab.com/article/${idx}`,
    date: new Date(+NOW - idx * 3600 * 1000).toISOString()
  }));
  const capped = pickNews(many, { now: NOW });
  assert.equal(capped.length, 60);
  assert.equal(capped[0].id, 'gi-post-0');
  assert.equal(capped[59].id, 'gi-post-59');
});

test('mergeNews preserves non-due game items untouched, drops >30d items, and keeps cached img/summary', () => {
  const existing = [
    { id: 'ww-kuro-1', game: 'ww', tag: 'update', title: 'Patch Notes for Version 3.8', summary: 'Bản cập nhật 3.8 của WuWa.', url: 'https://wutheringwaves.kurogame.com/en/main/news/detail/1', img: 'img/ww/abc.webp', imgSrc: 'https://cdn.example/ww.jpg', source: 'Kuro Games', date: daysAgo(4) },
    { id: 'tft-riot-1', game: 'tft', tag: 'update', title: 'Teamfight Tactics patch 16.4', summary: 'Cân bằng tướng bản 16.4.', url: 'https://teamfighttactics.leagueoflegends.com/en-us/news/game-updates/p16-4', img: '', imgSrc: '', source: 'Riot Games', date: daysAgo(6) },
    { id: 'gi-post-1', game: 'gi', tag: 'update', title: 'Version 7.3 Update Details', summary: 'Tóm tắt AI tiếng Việt đã lưu sẵn.', url: 'https://www.hoyolab.com/article/1', img: 'img/gi/cached.webp', imgSrc: 'https://example.com/cover.jpg', source: 'HoYoLAB', date: daysAgo(2) },
    { id: 'gi-post-old', game: 'gi', tag: 'media', title: 'Version 7.0 Trailer', summary: 'Quá cũ.', url: 'https://www.hoyolab.com/article/old', img: '', imgSrc: '', source: 'HoYoLAB', date: daysAgo(35) }
  ];
  const incoming = [
    { id: 'gi-post-1', game: 'gi', tag: 'update', title: 'Version 7.3 Update Details', summary: 'Raw English excerpt fallback...', url: 'https://www.hoyolab.com/article/1', img: '', imgSrc: 'https://example.com/cover.jpg', source: 'HoYoLAB', date: daysAgo(2) },
    { id: 'gi-post-2', game: 'gi', tag: 'media', title: 'Version 7.3 Trailer: Frost', summary: 'Trailer mới.', url: 'https://www.hoyolab.com/article/2', img: '', imgSrc: 'https://example.com/t2.jpg', source: 'HoYoLAB', date: daysAgo(1) },
    // Should be ignored because ww is NOT in due set
    { id: 'ww-kuro-99', game: 'ww', tag: 'media', title: 'Resonator Showcase | New', summary: 'Ignored non-due.', url: 'https://wutheringwaves.kurogame.com/en/main/news/detail/99', img: '', imgSrc: '', source: 'Kuro Games', date: daysAgo(0.5) }
  ];

  const merged = mergeNews(existing, incoming, new Set(['gi']), { now: NOW });
  // Non-due games kept untouched, non-due incoming ignored
  assert.ok(merged.some(x => x.id === 'ww-kuro-1'));
  assert.ok(merged.some(x => x.id === 'tft-riot-1'));
  assert.ok(!merged.some(x => x.id === 'ww-kuro-99'));
  // Old (>30d) dropped
  assert.ok(!merged.some(x => x.id === 'gi-post-old'));
  // Due game new item added
  assert.ok(merged.some(x => x.id === 'gi-post-2'));
  // Existing localized img and AI summary preserved on matching id + imgSrc
  const gi1 = merged.find(x => x.id === 'gi-post-1');
  assert.equal(gi1?.img, 'img/gi/cached.webp');
  assert.equal(gi1?.summary, 'Tóm tắt AI tiếng Việt đã lưu sẵn.');
});

test('summarizeNews caches by news:<id>, caps batch at max (<=8), and tolerates AI errors', async () => {
  const cache = { 'news:gi-cached': 'Bản tóm tắt đã có sẵn trong bộ nhớ đệm.' };
  const entries = [
    { id: 'gi-cached', title: 'Version 7.3 Update Details', text: 'Some long enough text for cached entry.' },
    ...Array.from({ length: 10 }, (_, i) => ({
      id: `gi-new-${i}`,
      title: `Version 7.${i} Trailer`,
      text: `Detailed description of trailer number ${i} with enough length to summarize.`
    }))
  ];
  let calledIds = [];
  let seenPrompt = '';
  let seenOpts = null;
  const fakeAsk = async (_model, prompt, _cwd, opts) => {
    seenPrompt = prompt;
    seenOpts = opts;
    calledIds = [...prompt.matchAll(/### id: ([^\n]+)/g)].map(m => m[1]);
    const summaries = Object.fromEntries(calledIds.map(id => [id, `Tóm tắt tiếng Việt ngắn gọn cho bài viết ${id}.`]));
    return { data: { summaries } };
  };

  const res = await summarizeNews(entries, cache, { max: 8, ask: fakeAsk, now: NOW });
  assert.equal(calledIds.length, 8);
  assert.deepEqual(seenOpts, { turns: 1, allowedTools: [] });
  assert.ok(seenPrompt.includes('<<<UNTRUSTED_NEWS_DATA>>>'));
  assert.ok(seenPrompt.includes('<<<END_UNTRUSTED_NEWS_DATA>>>'));
  assert.equal(res.done, 8);
  assert.equal(res.waiting, 2);
  assert.equal(res.failed, 0);
  assert.equal(res.summaries['gi-cached'], 'Bản tóm tắt đã có sẵn trong bộ nhớ đệm.');
  assert.equal(cache['news:gi-new-0'].text, 'Tóm tắt tiếng Việt ngắn gọn cho bài viết gi-new-0.');
  assert.equal(cache['news:gi-new-0'].at, NOW.toISOString());

  // Error handling: AI failure must not throw
  const failRes = await summarizeNews(
    [{ id: 'gi-err', title: 'Version 7.9 Trailer', text: 'Long enough description text for failing AI test.' }],
    cache,
    { max: 8, ask: async () => { throw new Error('network error'); } }
  );
  assert.equal(failRes.done, 0);
  assert.equal(failRes.failed, 1);
  assert.deepEqual(failRes.summaries, {});
});
