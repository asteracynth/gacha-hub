import test from 'node:test';
import assert from 'node:assert/strict';
import {
  WIKI_UPCOMING_CONFIG,
  extractCharacterNamesFromTitle,
  upcomingFromArticles,
  upcomingFromFutureBanners,
  crawlWikiUpcoming,
  crawlUpcoming
} from '../../crawler/sources/upcoming.mjs';
import { mergeUpcoming } from '../../crawler/merge.mjs';
import { findInternalKeys } from '../../crawler/lib/util.mjs';

const NOW = new Date('2026-12-17T12:00:00+07:00');
const daysAgo = d => new Date(+NOW - d * 864e5).toISOString();
const daysLater = d => new Date(+NOW + d * 864e5).toISOString();

test('extractCharacterNamesFromTitle extracts character names from official drip/preview/showcase/list/epithet titles', () => {
  const positive = [
    ['Extraterrestrial Satellite Communication | Castorice', ['Castorice']],
    ['Extraterrestrial Satellite Communication | Silver Wolf LV.999', ['Silver Wolf LV.999']],
    ["Extraterrestrial Satellite Communication | Aventurine's Friend Sparkle", ['Sparkle']],
    ['Character Preview | Dahlia - Sword Catalyst', ['Dahlia']],
    ['Character Teaser: Mavuika - Pyro Archon', ['Mavuika']],
    ['Liên Lạc Vệ Tinh Ngoài Hành Tinh | Phainon', ['Phainon']],
    ['Extraterrestrial Satellite Communication | Dan Heng • Permansor Terrae', ['Dan Heng • Permansor Terrae']],
    ['Agent Record | Evelyn', ['Evelyn']],
    ['Zenless Zone Zero Agent Preview: Yixuan', ['Yixuan']],
    ['Agent Profile — Trigger', ['Trigger']],
    ['Agent Preview: Sunbringer | Zenless Zone Zero', ['Sunbringer']],
    ['Character Introduction: Skirk', ['Skirk']],
    ['Character Skill Showcase — "Winter Palace\'s Attendant Shadow" Danica', ['Danica']],
    ['Character Skill Showcase — "Frostcrown Revival" Anastasya', ['Anastasya']],
    ['Giới Thiệu Nhân Vật — Yixuan', ['Yixuan']],
    ['Mavuika: Night-Igniting Flame', ['Mavuika']],
    ['Character Reveal: Cyrene', ['Cyrene']],
    ['Character Teaser - Skirk: The Abyss', ['Skirk']],
    ['Character Demo - Astra Yao', ['Astra Yao']],
    ['Version 7.4 Character Preview: Escoffier', ['Escoffier']],
    ['Resonator Combat Showcase | Camellya', ['Camellya']],
    ['Resonator Review | Futures\' Tithe — Hiyuki', ['Hiyuki']],
    ['Resonator Review | Voices of Azure Plume — Yangyang: Xuanling', ['Yangyang: Xuanling']],
    ['Drip: New 5-Star Resonator Brant', ['Brant']],
    ['Introducing Mavuika', ['Mavuika']],
    ['Introducing: Castorice, Mydei & Tribbie', ['Castorice', 'Mydei', 'Tribbie']],
    ['Honkai: Star Rail New Characters: Phainon, Cyrene', ['Phainon', 'Cyrene']],
    ['New Characters: Castorice, Anaxa & Hyacine', ['Castorice', 'Anaxa', 'Hyacine']],
    ['Nhân Vật Mới: Castorice, Mydei và Tribbie', ['Castorice', 'Mydei', 'Tribbie']]
  ];

  for (const [title, expected] of positive) {
    assert.deepEqual(
      extractCharacterNamesFromTitle(title),
      expected,
      `failed to extract from "${title}"`
    );
  }
});

test('extractCharacterNamesFromTitle rejects giveaways, outfits, weapons, banners, versions, and non-character titles', () => {
  const negative = [
    'Character Teaser Giveaway: Share to Win Primogems!',
    'Happy Birthday, Furina!',
    'Happy Birthday, Yixuan | Sect-Wide Celebration',
    'Version 7.3 Update Maintenance Notice',
    'Zenless Zone Zero Version 3.4 Character Avatars',
    'The Version 7.3 Event Calendar exclusive wallpaper is now available!',
    'The outfit, Sunbringer: Moonlit Promenade, is now available!',
    "Robin's outfit, Cosmic Beat, is now available!",
    'Character Event Wish "Reign of Serenity"',
    '[Version 3.8 Featured Resonator/Weapon Convene: Phase II]',
    'Version 7.3 Update Details',
    'Introducing Version 7.4',
    'Introducing the New Gameplay Mode',
    '5-Star Weapon Preview: Crimson Moon',
    'New Content Overview',
    'Dev Notes: Echo System Optimization',
    'New Character Trial Stages',
    'Official Soundtrack: Echoes of Amphoreus',
    'PlayStation: Pro Support',
    'Resonator Showcase | Jinhsi Rerun',
    "New Character: Sparkle's Rerun",
    'Agent Preview: New Eridu Tour',
    "Extraterrestrial Satellite Communication | Aventurine's Friend",
    "Extraterrestrial Satellite Communication | Aventurine's Friend New Mode",
    'Character Preview | Mavuika Story',
    'Character Teaser: Castorice Trailer',
    'Primogem Rewards: Participate in Zibai and Linnea\'s Topic Discussions and Earn Primogems'
  ];

  for (const title of negative) {
    assert.deepEqual(
      extractCharacterNamesFromTitle(title),
      [],
      `should NOT extract character from "${title}"`
    );
  }
});

test('upcomingFromArticles respects due games, excludes non-character games, and produces unified schema', () => {
  const articles = [
    {
      id: 'hsr-post-1',
      game: 'hsr',
      title: 'Extraterrestrial Satellite Communication | Castorice',
      text: 'Version 4.8 new 5-Star character Castorice arrives.',
      img: 'https://upload-os-bbs.hoyolab.com/castorice.jpg',
      url: 'https://www.hoyolab.com/article/1001',
      date: daysAgo(2),
      source: 'HoYoLAB'
    },
    {
      id: 'ww-kuro-2',
      game: 'ww',
      title: 'Resonator Review | Futures\' Tithe — Hiyuki',
      text: 'Meet Hiyuki.',
      url: 'https://wutheringwaves.kurogame.com/en/main/news/detail/2002',
      date: daysAgo(1),
      source: 'Kuro Games'
    },
    {
      id: 'idv-post-3',
      game: 'idv',
      title: 'Character Introduction: Hullabaloo',
      url: 'https://example.com/idv',
      date: daysAgo(1),
      source: 'Wiki'
    },
    {
      id: 'hsr-old-4',
      game: 'hsr',
      title: 'Extraterrestrial Satellite Communication | OldChar',
      url: 'https://www.hoyolab.com/article/old',
      date: daysAgo(120),
      source: 'HoYoLAB'
    }
  ];

  const out = upcomingFromArticles(articles, { due: new Set(['hsr']), now: NOW });
  assert.equal(out.length, 1);
  assert.equal(out[0].game, 'hsr');
  assert.equal(out[0].name, 'Castorice');
  assert.equal(out[0].status, 'official');
  assert.equal(out[0].src, 'official');
  assert.equal(out[0].sourceName, 'HoYoLAB');
  assert.equal(out[0].url, 'https://www.hoyolab.com/article/1001');
  assert.equal(out[0].version, '4.8');
  assert.ok(out[0].firstSeen);
  assert.ok(out[0].updatedAt);
  assert.deepEqual(findInternalKeys(out, 'upcoming'), []);
});

test('upcomingFromFutureBanners works for all tracked games and skips running, weapon, or non-due banners', () => {
  const items = [
    {
      id: 'gi-future',
      game: 'gi',
      kind: 'banner',
      bannerType: 'character',
      featured: ['Escoffier'],
      start: daysLater(10),
      end: daysLater(31),
      src: 'official',
      url: 'https://genshin.hoyoverse.com/en/news'
    },
    {
      id: 'hsr-future',
      game: 'hsr',
      kind: 'banner',
      bannerType: 'character',
      featured: ['Phainon'],
      warpVer: '4.8',
      start: daysLater(14),
      end: daysLater(35),
      src: 'official'
    },
    {
      id: 'hsr-running',
      game: 'hsr',
      kind: 'banner',
      bannerType: 'character',
      featured: ['AlreadyLive'],
      start: daysAgo(3),
      end: daysLater(10),
      src: 'official'
    },
    {
      id: 'gi-weapon',
      game: 'gi',
      kind: 'banner',
      bannerType: 'weapon',
      featured: ['SomeWeapon'],
      start: daysLater(10),
      end: daysLater(31),
      src: 'official'
    },
    {
      id: 'zzz-not-due',
      game: 'zzz',
      kind: 'banner',
      bannerType: 'character',
      featured: ['Cecilia Lorei'],
      start: daysLater(20),
      end: daysLater(40),
      src: 'official'
    }
  ];

  const out = upcomingFromFutureBanners(items, { due: new Set(['gi', 'hsr']), now: NOW });
  assert.deepEqual(out.map(x => `${x.game}:${x.name}`), ['gi:Escoffier', 'hsr:Phainon']);
  assert.equal(out[1].version, '4.8');
  assert.equal(out[1].status, 'official');
  assert.equal(out[1].src, 'official');
  assert.equal(out[1].date, items[1].start);
});

test('WIKI_UPCOMING_CONFIG enables verified GI/HSR/ZZZ/WW wikis and crawlWikiUpcoming isolates errors and respects due', async () => {
  assert.equal(WIKI_UPCOMING_CONFIG.gi.enabled, true);
  assert.equal(WIKI_UPCOMING_CONFIG.hsr.enabled, true);
  assert.equal(WIKI_UPCOMING_CONFIG.zzz.enabled, true);
  assert.equal(WIKI_UPCOMING_CONFIG.ww.enabled, true);
  assert.equal(WIKI_UPCOMING_CONFIG.pp.enabled, false);

  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    if (url.includes('prop=imageinfo')) {
      return {
        query: {
          pages: {
            10: {
              title: 'File:Character Hearthlorn Icon.png',
              imageinfo: [{ url: 'https://static.wikia.nocookie.net/houkai-star-rail/images/3/36/Character_Hearthlorn_Icon.png' }]
            }
          }
        }
      };
    }
    if (url.includes('genshin-impact.fandom.com')) {
      return {
        query: {
          categorymembers: [
            { title: 'Dainsleif' },
            { title: 'Skirk (Character)' },
            { title: 'List of Upcoming Characters' },
            { title: 'Anastasya/Lore' }
          ]
        }
      };
    }
    if (url.includes('honkai-star-rail.fandom.com')) {
      return {
        query: {
          categorymembers: [
            { title: 'Hearthlorn' },
            { title: 'Firefly • Afterflare' },
            { title: 'Trailblazer' }
          ]
        }
      };
    }
    return { query: { categorymembers: [] } };
  };

  // Non-due enabled wikis -> 0 requests (pp is disabled)
  const skipped = await crawlWikiUpcoming({ due: new Set(['pp']), now: NOW, fetchJson: fakeFetch });
  assert.equal(calls.length, 0);
  assert.equal(skipped.upcoming.length, 0);

  // Due gi + hsr -> queries gi category, hsr category + hsr imageinfo; filters Trailblazer & non-character pages
  const okRes = await crawlWikiUpcoming({ due: new Set(['gi', 'hsr']), now: NOW, fetchJson: fakeFetch });
  assert.equal(calls.length, 3);
  assert.ok(calls[0].includes('genshin-impact.fandom.com'));
  assert.ok(calls[0].includes('Category%3AUpcoming_Characters'));
  assert.ok(calls[1].includes('honkai-star-rail.fandom.com'));
  assert.ok(calls[2].includes('prop=imageinfo'));
  assert.deepEqual(okRes.upcoming.map(u => u.name), ['Dainsleif', 'Skirk', 'Hearthlorn', 'Firefly • Afterflare']);
  assert.equal(okRes.upcoming[0].src, 'wiki');
  assert.equal(okRes.upcoming[0].status, 'beta');
  const hearth = okRes.upcoming.find(u => u.name === 'Hearthlorn');
  assert.equal(hearth.imgSrc, 'https://static.wikia.nocookie.net/houkai-star-rail/images/3/36/Character_Hearthlorn_Icon.png');
  assert.equal(hearth.referer, 'https://honkai-star-rail.fandom.com/');
  assert.equal(okRes.errors.length, 0);

  // Network/timeout failure in wiki does not break crawlUpcoming
  const failRes = await crawlUpcoming({
    due: new Set(['gi']),
    articles: [{
      id: 'gi-post-99',
      game: 'gi',
      title: 'Character Introduction: Columbina',
      url: 'https://www.hoyolab.com/article/99',
      date: daysAgo(1),
      source: 'HoYoLAB'
    }],
    items: [],
    now: NOW,
    fetchJson: async () => { throw new Error('timeout'); }
  });
  assert.equal(failRes.errors.length, 1);
  assert.deepEqual(failRes.upcoming.map(u => u.name), ['Columbina']);
});

test('mergeUpcoming groups by normalized name, promotes leak -> beta -> official keeping firstSeen, and never downgrades', () => {
  const firstSeen = '2026-10-01T10:00:00+07:00';
  const old = [
    {
      id: 'hsr-up-castorice',
      game: 'hsr',
      name: 'Castorice',
      status: 'leak',
      src: 'community',
      sourceName: 'Leak Channel',
      url: 'https://example.com/leak-1',
      firstSeen,
      updatedAt: '2026-10-05T10:00:00+07:00'
    },
    {
      id: 'gi-up-ho-dao',
      game: 'gi',
      name: 'Hồ Đào',
      status: 'leak',
      src: 'community',
      sourceName: 'Leak Channel',
      url: 'https://example.com/leak-2',
      firstSeen,
      updatedAt: '2026-10-05T10:00:00+07:00'
    }
  ];

  // Step 1: promote leak -> beta
  const step1 = mergeUpcoming(old, [
    {
      id: 'hsr-beta-castorice',
      game: 'hsr',
      name: '  castorice ',
      status: 'beta',
      src: 'wiki',
      sourceName: 'Beta Wiki',
      url: 'https://example.com/beta-castorice',
      version: '4.8',
      firstSeen: '2026-11-15T10:00:00+07:00',
      updatedAt: '2026-11-15T10:00:00+07:00'
    },
    {
      id: 'gi-off-hodao',
      game: 'gi',
      name: 'Ho Dao',
      status: 'official',
      src: 'official',
      sourceName: 'HoYoLAB',
      url: 'https://www.hoyolab.com/article/555',
      firstSeen: '2026-12-10T10:00:00+07:00',
      updatedAt: '2026-12-10T10:00:00+07:00'
    }
  ], { due: new Set(['hsr', 'gi']), now: NOW });

  const castBeta = step1.find(u => u.game === 'hsr');
  assert.equal(castBeta.id, 'hsr-up-castorice'); // id preserved for localStorage stars/pulls
  assert.equal(castBeta.name, 'Castorice'); // preserves previous display casing on promotion
  assert.equal(castBeta.status, 'beta');
  assert.equal(castBeta.src, 'wiki');
  assert.equal(castBeta.sourceName, 'Beta Wiki');
  assert.equal(castBeta.url, 'https://example.com/beta-castorice');
  assert.equal(castBeta.firstSeen, firstSeen);

  const hoDao = step1.find(u => u.game === 'gi');
  assert.equal(hoDao.id, 'gi-up-ho-dao'); // accent/whitespace normalized match
  assert.equal(hoDao.name, 'Hồ Đào'); // preserves previous accented display name on promotion
  assert.equal(hoDao.status, 'official');
  assert.equal(hoDao.src, 'official');
  assert.equal(hoDao.firstSeen, firstSeen);

  // Step 2: promote beta -> official and attempt downgrade official -> leak (must NOT downgrade)
  const step2 = mergeUpcoming(step1, [
    {
      id: 'hsr-off-castorice',
      game: 'hsr',
      name: 'Castorice',
      status: 'official',
      src: 'official',
      sourceName: 'HoYoLAB',
      url: 'https://www.hoyolab.com/article/777',
      date: daysLater(20),
      when: 'Banner phiên bản 4.8',
      firstSeen: '2026-12-16T10:00:00+07:00',
      updatedAt: '2026-12-16T10:00:00+07:00'
    },
    {
      id: 'gi-leak-hodao',
      game: 'gi',
      name: 'Ho Dao',
      status: 'leak',
      src: 'community',
      sourceName: 'Random Leak',
      url: 'https://example.com/downgrade',
      firstSeen: '2026-12-17T10:00:00+07:00',
      updatedAt: '2026-12-17T10:00:00+07:00'
    }
  ], { due: new Set(['hsr', 'gi']), now: NOW });

  const castOff = step2.find(u => u.game === 'hsr');
  assert.equal(castOff.status, 'official');
  assert.equal(castOff.src, 'official');
  assert.equal(castOff.url, 'https://www.hoyolab.com/article/777');
  assert.equal(castOff.firstSeen, firstSeen);
  assert.equal(castOff.version, '4.8'); // carried over from beta

  const hoDaoStillOff = step2.find(u => u.game === 'gi');
  assert.equal(hoDaoStillOff.status, 'official');
  assert.equal(hoDaoStillOff.src, 'official');
  assert.equal(hoDaoStillOff.url, 'https://www.hoyolab.com/article/555');
  assert.equal(hoDaoStillOff.sourceName, 'HoYoLAB');

  // Step 3: dateless official drip does NOT erase existing future banner date/when
  const step3 = mergeUpcoming(step2, [
    {
      id: 'hsr-drip-castorice',
      game: 'hsr',
      name: 'Castorice',
      status: 'official',
      src: 'official',
      sourceName: 'HoYoLAB',
      url: 'https://www.hoyolab.com/article/778',
      when: 'Đã công bố chính thức',
      updatedAt: '2026-12-17T11:00:00+07:00'
    }
  ], { due: new Set(['hsr']), now: NOW });
  const castKeepDate = step3.find(u => u.game === 'hsr');
  assert.equal(castKeepDate.date, daysLater(20));
  assert.equal(castKeepDate.when, 'Banner phiên bản 4.8');
});

test('mergeUpcoming drops released characters & stale entries (>120d incl. article officials), backfills missing timestamps, keeps future banners & non-due games', () => {
  const old = [
    { id: 'gi-up-1', game: 'gi', name: 'Anastasya (Tsaritsa)', status: 'official', src: 'official', firstSeen: daysAgo(40), updatedAt: daysAgo(2) },
    { id: 'gi-up-dains', game: 'gi', name: 'Dainsleif', status: 'beta', src: 'wiki', firstSeen: daysAgo(400), updatedAt: daysAgo(200) },
    { id: 'gi-up-stale-official', game: 'gi', name: 'OldArticleChar', status: 'official', src: 'official', firstSeen: daysAgo(150), updatedAt: daysAgo(130) },
    { id: 'gi-up-fresh-official', game: 'gi', name: 'RecentArticleChar', status: 'official', src: 'official', firstSeen: daysAgo(90), updatedAt: daysAgo(30) },
    { id: 'gi-up-stale', game: 'gi', name: 'OldLeakChar', status: 'leak', src: 'community', firstSeen: daysAgo(180), updatedAt: daysAgo(130) },
    { id: 'gi-up-fresh-leak', game: 'gi', name: 'FreshLeakChar', status: 'leak', src: 'community', firstSeen: daysAgo(20), updatedAt: daysAgo(10) },
    { id: 'gi-up-future', game: 'gi', name: 'FutureBannerChar', status: 'official', src: 'official', date: daysLater(15), firstSeen: daysAgo(150), updatedAt: daysAgo(130) },
    { id: 'gi-up-no-ts', game: 'gi', name: 'LegacyNoTimestamps', status: 'official', src: 'official' },
    { id: 'zzz-up-sp', game: 'zzz', name: 'Nicole (bản SP)', status: 'leak', src: 'community' },
    { id: 'ww-not-due', game: 'ww', name: 'Anna', status: 'official', src: 'official' }
  ];

  const items = [
    { id: 'gi-b1', game: 'gi', kind: 'banner', bannerType: 'character', featured: ['Anastasya'], start: daysAgo(1), end: daysLater(20), src: 'official' },
    { id: 'gi-b2', game: 'gi', kind: 'banner', bannerType: 'character', featured: ['FutureBannerChar'], start: daysLater(15), end: daysLater(36), src: 'official' },
    { id: 'zzz-b1', game: 'zzz', kind: 'banner', bannerType: 'character', featured: ['Nicole'], start: daysAgo(5), end: daysLater(10), src: 'official' },
    { id: 'ww-b1', game: 'ww', kind: 'banner', bannerType: 'character', featured: ['Anna'], start: daysAgo(1), end: daysLater(20), src: 'official' }
  ];

  const merged = mergeUpcoming(old, [
    // Bad input attempting leak + src official must be sanitized
    { id: 'gi-bad', game: 'gi', name: 'SanitizedLeak', status: 'leak', src: 'official', sourceName: 'Forum', url: 'https://example.com/l' },
    // Non-due incoming must be ignored
    { id: 'ww-ignored', game: 'ww', name: 'IgnoredChar', status: 'official', src: 'official' }
  ], { due: new Set(['gi', 'zzz']), items, now: NOW });

  const ids = merged.map(u => u.id);
  assert.ok(!ids.includes('gi-up-1'), 'Anastasya (Tsaritsa) should be dropped once Anastasya banner is live');
  assert.ok(!ids.includes('gi-up-stale'), 'stale leak >120d should be dropped');
  assert.ok(!ids.includes('gi-up-dains'), 'stale wiki entry >120d should be dropped');
  assert.ok(!ids.includes('gi-up-stale-official'), 'stale official article entry >120d without future banner date should be dropped');
  assert.ok(ids.includes('gi-up-fresh-official'), 'recent official article entry <=120d should be kept');
  assert.ok(ids.includes('gi-up-fresh-leak'), 'recent leak <=120d should be kept');
  assert.ok(ids.includes('gi-up-future'), 'future banner character should be kept even if updatedAt >120d');
  assert.ok(ids.includes('gi-up-no-ts'), 'legacy entry missing firstSeen/updatedAt should not be dropped immediately');
  assert.ok(ids.includes('zzz-up-sp'), 'SP variant should not be dropped by base Nicole banner');
  assert.ok(ids.includes('ww-not-due'), 'non-due game item should stay untouched');
  assert.ok(!ids.includes('ww-ignored'), 'incoming item for non-due game should be ignored');

  const backfilled = merged.find(u => u.id === 'gi-up-no-ts');
  assert.ok(backfilled.firstSeen, 'missing firstSeen should be backfilled to now');
  assert.equal(backfilled.updatedAt, backfilled.firstSeen, 'missing updatedAt should be backfilled to now');

  // After >120 days from backfill without being seen again, legacy entry expires
  const later = new Date(+NOW + 125 * 864e5);
  const afterExpire = mergeUpcoming(merged, [], { due: new Set(['gi']), items: [], now: later });
  assert.ok(!afterExpire.some(u => u.id === 'gi-up-no-ts'), 'backfilled entry should expire after 120d without re-sighting');

  const sanitized = merged.find(u => u.id === 'gi-bad');
  assert.equal(sanitized.status, 'leak');
  assert.equal(sanitized.src, 'community');
  assert.deepEqual(findInternalKeys(merged, 'upcoming'), []);
});

test('mergeUpcoming drops legacy junk without url/sources and invalid character name', () => {
  const old = [
    {
      id: 'gi-up-legacy-junk',
      game: 'gi',
      name: '2 nhân vật mới (5★ Pyro cung, 4★ Dendro)',
      status: 'leak',
      src: 'community',
      firstSeen: daysAgo(10),
      updatedAt: daysAgo(10)
    },
    {
      id: 'gi-up-valid-name',
      game: 'gi',
      name: 'Columbina',
      status: 'leak',
      src: 'community',
      firstSeen: daysAgo(10),
      updatedAt: daysAgo(10)
    },
    {
      id: 'gi-up-has-source',
      game: 'gi',
      name: '2 nhân vật mới (5★ Pyro cung)',
      status: 'leak',
      src: 'community',
      sourceName: 'Forum',
      url: 'https://example.com/leak',
      firstSeen: daysAgo(10),
      updatedAt: daysAgo(10)
    }
  ];

  const merged = mergeUpcoming(old, [], { due: new Set(['gi']), now: NOW });
  assert.deepEqual(merged.map(u => u.id), ['gi-up-has-source', 'gi-up-valid-name']);
});

test('extractCharacterNamesFromTitle strips leading bracketed tags before matching series patterns', () => {
  const cases = [
    ['(Catchy) Agent Record | Hugie', ['Hugie']],
    ['Agent Record | Cecilia', ['Cecilia']],
    ['[ZZZ] Agent Record | Cecilia', ['Cecilia']],
    ['【Official】 Agent Record | Hugie', ['Hugie']],
    ['Zenless Zone Zero | (Catchy) Agent Record | Hugie', ['Hugie']],
    ['(Catchy) Robin Character Demo - "Intermission Flight"', ['Robin']]
  ];
  for (const [title, expected] of cases) {
    assert.deepEqual(
      extractCharacterNamesFromTitle(title),
      expected,
      `failed to strip leading tag from "${title}"`
    );
  }
});

test('mergeUpcoming merges unique word-prefix short/full names in same game while keeping variants and ambiguous names separate', () => {
  const earlier = '2026-11-10T10:00:00+07:00';
  const later = '2026-12-16T10:00:00+07:00';

  const incoming = [
    {
      id: 'zzz-up-cecilia',
      game: 'zzz',
      name: 'Cecilia',
      status: 'official',
      src: 'official',
      sourceName: 'HoYoLAB',
      sources: ['HoYoLAB'],
      url: 'https://www.hoyolab.com/article/47586380',
      firstSeen: later,
      updatedAt: later
    },
    {
      id: 'zzz-up-cecilia-lorei',
      game: 'zzz',
      name: 'Cecilia Lorei',
      status: 'beta',
      src: 'wiki',
      sourceName: 'Zenless Zone Zero Wiki',
      sources: ['Zenless Zone Zero Wiki'],
      url: 'https://zenless-zone-zero.fandom.com/wiki/Cecilia_Lorei',
      firstSeen: earlier,
      updatedAt: later
    },
    {
      id: 'zzz-up-hugie',
      game: 'zzz',
      name: 'Hugie',
      status: 'official',
      src: 'official',
      sourceName: 'HoYoLAB',
      sources: ['HoYoLAB'],
      url: 'https://www.hoyolab.com/article/47586385',
      firstSeen: later,
      updatedAt: later
    },
    {
      id: 'zzz-up-hugie-hermond',
      game: 'zzz',
      name: 'Hugie Hermond',
      status: 'beta',
      src: 'community',
      sourceName: 'Nanoka',
      sources: ['Nanoka'],
      url: 'https://zzz.nanoka.cc/character/hugie',
      firstSeen: earlier,
      updatedAt: later
    },
    // Variant must NOT merge with base name
    {
      id: 'hsr-up-firefly',
      game: 'hsr',
      name: 'Firefly',
      status: 'official',
      src: 'official',
      sourceName: 'HoYoLAB',
      url: 'https://www.hoyolab.com/article/ff1',
      firstSeen: earlier,
      updatedAt: later
    },
    {
      id: 'hsr-up-firefly-afterflare',
      game: 'hsr',
      name: 'Firefly • Afterflare',
      status: 'beta',
      src: 'wiki',
      sourceName: 'Honkai: Star Rail Wiki',
      url: 'https://honkai-star-rail.fandom.com/wiki/Firefly_Afterflare',
      firstSeen: later,
      updatedAt: later
    },
    // Ambiguous prefix ("Yi" matches both "Yi Xuan" and "Yi Ren") must NOT merge
    {
      id: 'zzz-up-yi',
      game: 'zzz',
      name: 'Yi',
      status: 'official',
      src: 'official',
      sourceName: 'HoYoLAB',
      url: 'https://www.hoyolab.com/article/yi',
      firstSeen: later,
      updatedAt: later
    },
    {
      id: 'zzz-up-yi-xuan',
      game: 'zzz',
      name: 'Yi Xuan',
      status: 'beta',
      src: 'wiki',
      sourceName: 'Zenless Zone Zero Wiki',
      url: 'https://zenless-zone-zero.fandom.com/wiki/Yi_Xuan',
      firstSeen: earlier,
      updatedAt: later
    },
    {
      id: 'zzz-up-yi-ren',
      game: 'zzz',
      name: 'Yi Ren',
      status: 'beta',
      src: 'wiki',
      sourceName: 'Zenless Zone Zero Wiki',
      url: 'https://zenless-zone-zero.fandom.com/wiki/Yi_Ren',
      firstSeen: earlier,
      updatedAt: later
    }
  ];

  const merged = mergeUpcoming([], incoming, { due: new Set(['zzz', 'hsr']), now: NOW });

  const zzzNames = merged.filter(u => u.game === 'zzz').map(u => u.name);
  assert.deepEqual(zzzNames, ['Cecilia Lorei', 'Hugie Hermond', 'Yi', 'Yi Ren', 'Yi Xuan']);

  const cecilia = merged.find(u => u.game === 'zzz' && u.name === 'Cecilia Lorei');
  assert.equal(cecilia.status, 'official');
  assert.equal(cecilia.src, 'official');
  assert.equal(cecilia.url, 'https://www.hoyolab.com/article/47586380');
  assert.equal(cecilia.firstSeen, earlier);
  assert.deepEqual(cecilia.sources.slice().sort(), ['HoYoLAB', 'Zenless Zone Zero Wiki']);

  const hugie = merged.find(u => u.game === 'zzz' && u.name === 'Hugie Hermond');
  assert.equal(hugie.status, 'official');
  assert.equal(hugie.src, 'official');
  assert.equal(hugie.url, 'https://www.hoyolab.com/article/47586385');
  assert.equal(hugie.firstSeen, earlier);
  assert.deepEqual(hugie.sources.slice().sort(), ['HoYoLAB', 'Nanoka']);

  const hsrNames = merged.filter(u => u.game === 'hsr').map(u => u.name);
  assert.deepEqual(hsrNames, ['Firefly', 'Firefly • Afterflare']);

  // Pre-existing duplicates in old feed are also collapsed on next merge even with empty incoming
  const oldDupes = [
    {
      id: 'zzz-up-cecilia',
      game: 'zzz',
      name: 'Cecilia',
      status: 'official',
      src: 'official',
      sourceName: 'HoYoLAB',
      sources: ['HoYoLAB'],
      url: 'https://www.hoyolab.com/article/47586380',
      firstSeen: later,
      updatedAt: later
    },
    {
      id: 'zzz-up-cecilia-lorei',
      game: 'zzz',
      name: 'Cecilia Lorei',
      status: 'beta',
      src: 'wiki',
      sourceName: 'Zenless Zone Zero Wiki',
      sources: ['Zenless Zone Zero Wiki'],
      url: 'https://zenless-zone-zero.fandom.com/wiki/Cecilia_Lorei',
      firstSeen: earlier,
      updatedAt: earlier
    },
    {
      id: 'zzz-up-nicole',
      game: 'zzz',
      name: 'Nicole',
      status: 'beta',
      src: 'wiki',
      sourceName: 'Zenless Zone Zero Wiki',
      url: 'https://zenless-zone-zero.fandom.com/wiki/Nicole',
      firstSeen: earlier,
      updatedAt: later
    },
    {
      id: 'zzz-up-nicole-sp',
      game: 'zzz',
      name: 'Nicole (bản SP)',
      status: 'leak',
      src: 'community',
      sourceName: 'Leak',
      url: 'https://example.com/nicole-sp',
      firstSeen: later,
      updatedAt: later
    }
  ];

  const cleanedOld = mergeUpcoming(oldDupes, [], { due: new Set(['zzz']), now: NOW });
  assert.deepEqual(cleanedOld.map(u => u.name), ['Cecilia Lorei', 'Nicole', 'Nicole (bản SP)']);
  const oldCecilia = cleanedOld.find(u => u.name === 'Cecilia Lorei');
  assert.equal(oldCecilia.status, 'official');
  assert.equal(oldCecilia.url, 'https://www.hoyolab.com/article/47586380');
  assert.equal(oldCecilia.firstSeen, earlier);
  assert.equal(oldCecilia.updatedAt, later);
  assert.deepEqual(oldCecilia.sources.slice().sort(), ['HoYoLAB', 'Zenless Zone Zero Wiki']);
});

test('mergeUpcoming re-validates old article-sourced entries against re-crawled articles', async () => {
  const articleUrl = 'https://www.hoyolab.com/article/47586385';
  const kuroUrl = 'https://wutheringwaves.kurogame.com/en/main/news/detail/9999';
  const oldCatchy = {
    id: 'zzz-up-catchy',
    game: 'zzz',
    name: 'Catchy',
    status: 'official',
    src: 'official',
    sourceName: 'HoYoLAB',
    sources: ['HoYoLAB'],
    url: articleUrl,
    firstSeen: daysAgo(15),
    updatedAt: daysAgo(10)
  };
  const oldMultiSource = {
    id: 'zzz-up-phantom',
    game: 'zzz',
    name: 'Phantom',
    status: 'official',
    src: 'official',
    sourceName: 'HoYoLAB',
    sources: ['HoYoLAB', 'Zenless Zone Zero Wiki'],
    url: articleUrl,
    wiki: 'https://zenless-zone-zero.fandom.com/wiki/Phantom',
    firstSeen: daysAgo(15),
    updatedAt: daysAgo(10)
  };
  const oldKuroMulti = {
    id: 'ww-up-kuro-multi',
    game: 'ww',
    name: 'Lucielle',
    status: 'official',
    src: 'official',
    sourceName: 'Kuro Games',
    sources: ['Kuro Games', 'Nanoka'],
    url: kuroUrl,
    firstSeen: daysAgo(12),
    updatedAt: daysAgo(8)
  };

  // 1. End-to-end via crawlUpcoming: article 47586385 is in this run and only extracts "Hugie"
  const upRes = await crawlUpcoming({
    due: new Set(['zzz']),
    wikiEnabled: false,
    articles: [
      {
        id: 'zzz-post-47586385',
        game: 'zzz',
        title: '(Catchy) Agent Record | Hugie',
        url: articleUrl,
        date: daysAgo(2),
        source: 'HoYoLAB'
      }
    ],
    now: NOW
  });
  assert.ok(upRes.crawledArticleUrls.get('zzz')?.has(articleUrl));

  const mergedRecrawled = mergeUpcoming(
    [oldCatchy, oldMultiSource, oldKuroMulti],
    upRes.upcoming,
    {
      due: new Set(['zzz']),
      crawledArticles: upRes.crawledArticleUrls,
      now: NOW
    }
  );
  // "Catchy" (sole source = re-crawled article 47586385) is removed; "Hugie" is added
  assert.equal(mergedRecrawled.find(u => u.game === 'zzz' && u.name === 'Catchy'), undefined);
  assert.ok(mergedRecrawled.find(u => u.game === 'zzz' && u.name === 'Hugie'));
  // Multi-source entry stays, losing only the HoYoLAB article source
  const phantom = mergedRecrawled.find(u => u.game === 'zzz' && u.name === 'Phantom');
  assert.ok(phantom);
  assert.deepEqual(phantom.sources, ['Zenless Zone Zero Wiki']);
  assert.equal(phantom.sourceName, 'Zenless Zone Zero Wiki');
  assert.equal(phantom.url, 'https://zenless-zone-zero.fandom.com/wiki/Phantom');
  // Non-due game ("ww") is completely untouched
  const untouchedWw = mergedRecrawled.find(u => u.game === 'ww' && u.name === 'Lucielle');
  assert.deepEqual(untouchedWw, oldKuroMulti);

  // 2. Article NOT in this crawl run (drifted off feed) -> "Catchy" is kept as before
  const mergedNotCrawled = mergeUpcoming(
    [oldCatchy],
    [],
    {
      due: new Set(['zzz']),
      crawledArticles: new Map([['zzz', new Set(['https://www.hoyolab.com/article/99999999'])]]),
      now: NOW
    }
  );
  assert.equal(mergedNotCrawled.length, 1);
  assert.equal(mergedNotCrawled[0].name, 'Catchy');

  // 3. Default (no crawledArticles) -> backward-compatible, keeps "Catchy"
  const mergedDefault = mergeUpcoming([oldCatchy], [], { due: new Set(['zzz']), now: NOW });
  assert.equal(mergedDefault.length, 1);
  assert.equal(mergedDefault[0].name, 'Catchy');

  // 4. Non-due game with its article present in crawledArticles -> untouched
  const mergedNonDue = mergeUpcoming(
    [oldCatchy],
    [],
    {
      due: new Set(['gi']),
      crawledArticles: new Map([['zzz', new Set([articleUrl])]]),
      now: NOW
    }
  );
  assert.equal(mergedNonDue.length, 1);
  assert.deepEqual(mergedNonDue[0], oldCatchy);

  // 5. Kuro multi-source entry when ww is due and kuroUrl yields nothing -> drops only "Kuro Games"
  const mergedWwDue = mergeUpcoming(
    [oldKuroMulti],
    [],
    {
      due: new Set(['ww']),
      crawledArticles: new Map([['ww', new Set([kuroUrl])]]),
      now: NOW
    }
  );
  assert.equal(mergedWwDue.length, 1);
  assert.deepEqual(mergedWwDue[0].sources, ['Nanoka']);
  assert.equal(mergedWwDue[0].sourceName, 'Nanoka');
  assert.equal(mergedWwDue[0].url, undefined);
});

test('mergeUpcoming distinguishes via (title/text/ai) and only prunes when the article was sufficiently re-checked', async () => {
  const catchyUrl = 'https://www.hoyolab.com/article/47586385';
  const textUrl = 'https://www.hoyolab.com/article/5001';
  const aiUrl = 'https://www.hoyolab.com/article/5002';
  const giveawayUrl = 'https://www.hoyolab.com/article/5003';

  const textArticleFull = {
    id: 'hsr-post-5001',
    game: 'hsr',
    title: 'Amphoreus Saga | Mydei',
    text: 'English VA: Gabriel Warburton. New 5-Star character Mydei joins the Chrysos Heirs in Amphoreus.',
    url: textUrl,
    date: daysAgo(2),
    source: 'HoYoLAB'
  };
  const aiArticleFull = {
    id: 'hsr-post-5002',
    game: 'hsr',
    title: 'Astral Dispatch — Meet a New Playable Ally',
    text: 'Voice Actor: Kana Hanazawa. A mysterious new ally named Nyxia appears in the upcoming story chapter.',
    url: aiUrl,
    date: daysAgo(2),
    source: 'HoYoLAB'
  };

  // 0. Verify via tags produced by crawlUpcoming: 'title', 'text', 'ai'
  const initCache = {};
  const initRes = await crawlUpcoming({
    due: new Set(['zzz', 'hsr']),
    wikiEnabled: false,
    aiEnabled: true,
    aiCache: initCache,
    aiReady: () => true,
    ask: async () => ({ data: { posts: [{ postId: 'hsr-post-5002', names: ['Nyxia'], playable: true }] } }),
    articles: [
      {
        id: 'zzz-post-47586385',
        game: 'zzz',
        title: '(Catchy) Agent Record | Hugie',
        url: catchyUrl,
        date: daysAgo(2),
        source: 'HoYoLAB'
      },
      textArticleFull,
      aiArticleFull
    ],
    now: NOW
  });
  assert.equal(initRes.upcoming.find(u => u.name === 'Hugie')?.via, 'title');
  assert.equal(initRes.upcoming.find(u => u.name === 'Mydei')?.via, 'text');
  assert.equal(initRes.upcoming.find(u => u.name === 'Nyxia')?.via, 'ai');

  const oldMydeiText = {
    id: 'hsr-up-mydei',
    game: 'hsr',
    name: 'Mydei',
    status: 'official',
    src: 'official',
    via: 'text',
    sourceName: 'HoYoLAB',
    sources: ['HoYoLAB'],
    url: textUrl,
    firstSeen: daysAgo(15),
    updatedAt: daysAgo(10)
  };
  const oldLegacyNoVia = {
    id: 'hsr-up-legacy',
    game: 'hsr',
    name: 'LegacyTextChar',
    status: 'official',
    src: 'official',
    sourceName: 'HoYoLAB',
    sources: ['HoYoLAB'],
    url: textUrl,
    firstSeen: daysAgo(15),
    updatedAt: daysAgo(10)
  };
  const oldNyxiaAi = {
    id: 'hsr-up-nyxia',
    game: 'hsr',
    name: 'Nyxia',
    status: 'official',
    src: 'official',
    via: 'ai',
    sourceName: 'HoYoLAB',
    sources: ['HoYoLAB'],
    url: aiUrl,
    firstSeen: daysAgo(15),
    updatedAt: daysAgo(10)
  };
  const oldCatchyViaTitle = {
    id: 'zzz-up-catchy',
    game: 'zzz',
    name: 'Catchy',
    status: 'official',
    src: 'official',
    via: 'title',
    sourceName: 'HoYoLAB',
    sources: ['HoYoLAB'],
    url: catchyUrl,
    firstSeen: daysAgo(15),
    updatedAt: daysAgo(10)
  };

  // 1. Title-only article (no body text) -> keeps via:'text' and legacy non-pattern entries
  const titleOnlyRes = await crawlUpcoming({
    due: new Set(['hsr']),
    wikiEnabled: false,
    articles: [{ ...textArticleFull, text: '' }],
    now: NOW
  });
  const textInfo = titleOnlyRes.crawledArticleUrls.get('hsr')?.get(textUrl);
  assert.equal(textInfo?.text, false);
  assert.equal(textInfo?.full, false);
  const keptText = mergeUpcoming(
    [oldMydeiText, oldLegacyNoVia],
    titleOnlyRes.upcoming,
    { due: new Set(['hsr']), crawledArticles: titleOnlyRes.crawledArticleUrls, now: NOW }
  );
  assert.ok(keptText.find(u => u.name === 'Mydei'));
  assert.ok(keptText.find(u => u.name === 'LegacyTextChar'));

  // 2. AI did not run (aiEnabled:false or AI error) -> keeps via:'ai'
  const noAiRes = await crawlUpcoming({
    due: new Set(['hsr']),
    wikiEnabled: false,
    aiEnabled: false,
    aiCache: {},
    articles: [aiArticleFull],
    now: NOW
  });
  assert.equal(noAiRes.crawledArticleUrls.get('hsr')?.get(aiUrl)?.ai, false);
  const keptNoAi = mergeUpcoming(
    [oldNyxiaAi],
    noAiRes.upcoming,
    { due: new Set(['hsr']), crawledArticles: noAiRes.crawledArticleUrls, now: NOW }
  );
  assert.ok(keptNoAi.find(u => u.name === 'Nyxia'));

  const aiErrRes = await crawlUpcoming({
    due: new Set(['hsr']),
    wikiEnabled: false,
    aiEnabled: true,
    aiCache: {},
    aiReady: () => true,
    ask: async () => { throw new Error('rate limit'); },
    articles: [aiArticleFull],
    now: NOW
  });
  assert.equal(aiErrRes.crawledArticleUrls.get('hsr')?.get(aiUrl)?.ai, false);
  const keptAiErr = mergeUpcoming(
    [oldNyxiaAi],
    aiErrRes.upcoming,
    { due: new Set(['hsr']), crawledArticles: aiErrRes.crawledArticleUrls, now: NOW }
  );
  assert.ok(keptAiErr.find(u => u.name === 'Nyxia'));

  // 3. AI ran on article with body text and returned no name -> deletes via:'ai' (fresh & cached)
  const emptyAiCache = {};
  const aiEmptyRes = await crawlUpcoming({
    due: new Set(['hsr']),
    wikiEnabled: false,
    aiEnabled: true,
    aiCache: emptyAiCache,
    aiReady: () => true,
    ask: async () => ({ data: { posts: [{ postId: 'hsr-post-5002', names: [], playable: null }] } }),
    articles: [aiArticleFull],
    now: NOW
  });
  assert.equal(aiEmptyRes.aiCalls, 1);
  assert.equal(aiEmptyRes.crawledArticleUrls.get('hsr')?.get(aiUrl)?.ai, true);
  assert.equal(aiEmptyRes.crawledArticleUrls.get('hsr')?.get(aiUrl)?.full, true);
  const prunedAi = mergeUpcoming(
    [oldNyxiaAi],
    aiEmptyRes.upcoming,
    { due: new Set(['hsr']), crawledArticles: aiEmptyRes.crawledArticleUrls, now: NOW }
  );
  assert.equal(prunedAi.find(u => u.name === 'Nyxia'), undefined);

  const aiCachedRes = await crawlUpcoming({
    due: new Set(['hsr']),
    wikiEnabled: false,
    aiEnabled: true,
    aiCache: emptyAiCache,
    aiReady: () => true,
    ask: async () => { throw new Error('should not call AI on valid cache'); },
    articles: [aiArticleFull],
    now: NOW
  });
  assert.equal(aiCachedRes.aiCalls, 0);
  assert.equal(aiCachedRes.crawledArticleUrls.get('hsr')?.get(aiUrl)?.ai, true);
  const prunedAiCached = mergeUpcoming(
    [oldNyxiaAi],
    aiCachedRes.upcoming,
    { due: new Set(['hsr']), crawledArticles: aiCachedRes.crawledArticleUrls, now: NOW }
  );
  assert.equal(prunedAiCached.find(u => u.name === 'Nyxia'), undefined);

  // 4. Catchy (via:'title') and denied title-only post: via:'title' deleted without body, via:'text' kept
  const titlePruneRes = await crawlUpcoming({
    due: new Set(['zzz']),
    wikiEnabled: false,
    articles: [
      {
        id: 'zzz-post-47586385',
        game: 'zzz',
        title: '(Catchy) Agent Record | Hugie',
        url: catchyUrl,
        date: daysAgo(2),
        source: 'HoYoLAB'
      },
      {
        id: 'zzz-post-5003',
        game: 'zzz',
        title: 'Character Teaser Giveaway: Share to Win Primogems!',
        url: giveawayUrl,
        date: daysAgo(2),
        source: 'HoYoLAB'
      }
    ],
    now: NOW
  });
  const oldGiveawayTitle = {
    id: 'zzz-up-badtitle',
    game: 'zzz',
    name: 'BadTitle',
    status: 'official',
    src: 'official',
    via: 'title',
    sourceName: 'HoYoLAB',
    sources: ['HoYoLAB'],
    url: giveawayUrl,
    firstSeen: daysAgo(10),
    updatedAt: daysAgo(5)
  };
  const oldGiveawayText = {
    id: 'zzz-up-badtext',
    game: 'zzz',
    name: 'BadText',
    status: 'official',
    src: 'official',
    via: 'text',
    sourceName: 'HoYoLAB',
    sources: ['HoYoLAB'],
    url: giveawayUrl,
    firstSeen: daysAgo(10),
    updatedAt: daysAgo(5)
  };
  const prunedTitle = mergeUpcoming(
    [oldCatchyViaTitle, oldGiveawayTitle, oldGiveawayText],
    titlePruneRes.upcoming,
    { due: new Set(['zzz']), crawledArticles: titlePruneRes.crawledArticleUrls, now: NOW }
  );
  assert.equal(prunedTitle.find(u => u.name === 'Catchy'), undefined);
  assert.ok(prunedTitle.find(u => u.name === 'Hugie'));
  assert.equal(prunedTitle.find(u => u.name === 'BadTitle'), undefined);
  assert.ok(prunedTitle.find(u => u.name === 'BadText'));
});
