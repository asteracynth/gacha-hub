import test from 'node:test';
import assert from 'node:assert/strict';
import { applyAiEvents } from '../../crawler/ai/apply.mjs';
import { mergeItems } from '../../crawler/merge.mjs';

const URL_CAL = 'https://example.com/cal';
const ev = (overrides = {}) => ({
  title: 'Stygian Onslaught',
  start: '2026-12-23T09:00:00+07:00',
  end: '2027-01-26T02:59:00+07:00',
  timed: true,
  rewards: [],
  summary: '',
  ...overrides
});

test('case A: removes leftover -cal- item when matching an official event notice and carries missing metadata', () => {
  const items = [
    {
      id: 'gi-cal-7.3-stygianonslaught',
      game: 'gi',
      kind: 'endgame',
      title: 'Ảo Cảnh Hiểm Ác',
      titleEn: 'Stygian Onslaught',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-26T02:59:00+07:00',
      src: 'official',
      rewardBy: 'sonnet',
      reward: 'Primogem ×450',
      free: true,
      summary: 'Old calendar summary'
    },
    {
      id: 'gi-ann-21168',
      game: 'gi',
      kind: 'event',
      title: 'Ảo Cảnh Hiểm Ác',
      titleEn: 'Stygian Onslaught',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-26T02:59:00+07:00',
      src: 'official'
    }
  ];

  const res = applyAiEvents(items, { game: 'gi', ver: '7.3', events: [ev()], url: URL_CAL, by: 'sonnet' });
  assert.deepEqual(res, { added: 0, filled: 0 });
  assert.deepEqual(items.map(i => i.id), ['gi-ann-21168']);
  assert.equal(items[0].reward, 'Primogem ×450');
  assert.equal(items[0].free, true);
  assert.equal(items[0].rewardBy, 'sonnet');
  assert.equal(items[0].summary, 'Old calendar summary');
});

test('case A: matches -ann- notice whose kind is endgame and ignores rule-based -endgame- items', () => {
  const items = [
    {
      id: 'gi-endgame-stygian',
      game: 'gi',
      kind: 'endgame',
      title: 'Stygian Onslaught',
      titleEn: 'Stygian Onslaught',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-26T02:59:00+07:00',
      src: 'rule'
    },
    {
      id: 'gi-cal-7.3-stygianonslaught',
      game: 'gi',
      kind: 'endgame',
      title: 'Stygian Onslaught',
      titleEn: 'Stygian Onslaught',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-26T02:59:00+07:00',
      src: 'official',
      rewardBy: 'sonnet',
      reward: 'Primogem ×450',
      free: true
    },
    {
      id: 'gi-ann-21168',
      game: 'gi',
      kind: 'endgame',
      title: 'Ảo Cảnh Hiểm Ác',
      titleEn: 'Stygian Onslaught',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-26T02:59:00+07:00',
      src: 'official'
    }
  ];

  const res = applyAiEvents(items, { game: 'gi', ver: '7.3', events: [ev()], url: URL_CAL, by: 'sonnet' });
  assert.deepEqual(res, { added: 0, filled: 0 });
  assert.deepEqual(items.map(i => i.id), ['gi-endgame-stygian', 'gi-ann-21168']);
  assert.equal(items[0].reward, undefined);
  assert.equal(items[1].reward, 'Primogem ×450');
  assert.equal(items[1].free, true);
  assert.equal(items[1].rewardBy, 'sonnet');
});

test('case A: does not overwrite existing notice metadata or fresh event reward with leftover calendar item', () => {
  const items = [
    {
      id: 'gi-cal-7.3-stygianonslaught',
      game: 'gi',
      kind: 'event',
      title: 'Stygian Onslaught',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-26T02:59:00+07:00',
      reward: 'Primogem ×300',
      free: false,
      rewardBy: 'old-ai',
      summary: 'Old summary'
    },
    {
      id: 'gi-ann-21168',
      game: 'gi',
      kind: 'event',
      title: 'Ảo Cảnh Hiểm Ác',
      titleEn: 'Stygian Onslaught',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-26T02:59:00+07:00',
      src: 'official',
      summary: 'Official summary'
    }
  ];

  const freshEv = ev({ rewards: [{ name: 'Primogem', qty: '450' }], summary: 'New summary' });
  const res = applyAiEvents(items, { game: 'gi', ver: '7.3', events: [freshEv], url: URL_CAL, by: 'sonnet' });
  assert.deepEqual(res, { added: 0, filled: 1 });
  assert.deepEqual(items.map(i => i.id), ['gi-ann-21168']);
  assert.equal(items[0].reward, 'Primogem ×450');
  assert.equal(items[0].free, true);
  assert.equal(items[0].rewardBy, 'sonnet');
  assert.equal(items[0].summary, 'Official summary');
});

test('case A: does not match a rule-based -endgame- item when no -ann- notice exists', () => {
  const items = [
    {
      id: 'gi-endgame-stygian',
      game: 'gi',
      kind: 'endgame',
      title: 'Stygian Onslaught',
      titleEn: 'Stygian Onslaught',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-26T02:59:00+07:00',
      src: 'rule'
    }
  ];

  const res = applyAiEvents(items, {
    game: 'gi',
    ver: '7.3',
    events: [ev({ rewards: [{ name: 'Primogem', qty: '450' }] })],
    url: URL_CAL,
    by: 'sonnet'
  });
  assert.deepEqual(res, { added: 1, filled: 0 });
  assert.equal(items[0].reward, undefined);
  assert.equal(items.some(i => i.id === 'gi-cal-7.3-stygianonslaught'), true);
});

test('case B: matches all four Petit Planet outfit/furniture pairs, removes leftover -cal- items, and leaves banners unchanged', () => {
  const banners = [
    {
      id: 'pp-post-47645566',
      game: 'pp',
      kind: 'banner',
      bannerType: 'outfit',
      title: 'Gọi Thuyền Biển Sao: Ngôi Sao Tìm Mộng & Ngân Hà Tìm Mộng',
      titleEn: 'Limited-Time Starsea Call: The Astral Dreamseeker and Galactic Dreamseeker outfits are now available for a limited time!',
      start: '2026-12-03T23:00:00+07:00',
      end: '2027-01-13T04:59:00+07:00',
      src: 'official'
    },
    {
      id: 'pp-post-floradise',
      game: 'pp',
      kind: 'banner',
      bannerType: 'furniture',
      title: 'Floradise',
      titleEn: 'Limited-Time Starsea Call: Floradise furniture set now available for a limited time!',
      start: '2026-12-03T23:00:00+07:00',
      end: '2027-02-24T04:29:00+07:00',
      src: 'official'
    },
    {
      id: 'pp-post-cloudwaltz',
      game: 'pp',
      kind: 'banner',
      bannerType: 'outfit',
      title: 'Cloud Waltz & Unfallen Rain',
      titleEn: 'Limited-Time Starsea Call: The Cloud Waltz and Unfallen Rain outfits are now available for a limited time!',
      start: '2026-12-03T23:00:00+07:00',
      end: '2027-01-05T04:59:00+07:00',
      src: 'official'
    },
    {
      id: 'pp-post-sprouting',
      game: 'pp',
      kind: 'banner',
      bannerType: 'furniture',
      title: 'Sprouting Star',
      titleEn: 'Limited-Time Starsea Call: Sprouting Star furniture set now available for a limited time!',
      start: '2026-12-03T23:00:00+07:00',
      end: '2027-01-05T04:59:00+07:00',
      src: 'official'
    }
  ];
  const snapshot = structuredClone(banners);
  const leftoverCal = {
    id: 'pp-cal-x-newoutfitsastraldreamseekergalacticdream',
    game: 'pp',
    kind: 'event',
    title: 'New Outfits: Astral Dreamseeker & Galactic Dreamseeker',
    start: '2026-12-04T09:00:00+07:00',
    end: '2027-01-13T02:59:00+07:00',
    src: 'official'
  };
  const items = [...banners, leftoverCal];
  const events = [
    ev({ title: 'New Outfits: Astral Dreamseeker & Galactic Dreamseeker', start: '2026-12-04T09:00:00+07:00', end: '2027-01-13T02:59:00+07:00' }),
    ev({ title: 'Floradise Furniture Set Available', start: '2026-12-04T09:00:00+07:00', end: '2027-02-24T02:59:00+07:00' }),
    ev({ title: 'New Outfits: Cloud Waltz & Unfallen Rain', start: '2026-12-04T09:00:00+07:00', end: '2027-01-05T02:59:00+07:00' }),
    ev({ title: 'New Furniture Set: Sprouting Star', start: '2026-12-04T09:00:00+07:00', end: '2027-01-05T02:59:00+07:00' })
  ];

  const res = applyAiEvents(items, { game: 'pp', ver: 'x', events, url: URL_CAL, by: 'sonnet' });
  assert.deepEqual(res, { added: 0, filled: 0 });
  assert.deepEqual(items, snapshot);
});

test('case B: keeps cosmetic releases without a banner and removes leftover -cal- once banner arrives later', () => {
  const items = [];
  const futureEvents = [
    ev({ title: 'New Outfits: Wildbloom Promenade & Wildbloom Saunter', start: '2027-01-13T09:00:00+07:00', end: '2027-02-24T02:59:00+07:00' }),
    ev({ title: 'New Outfits: Everbliss & Everjoy', start: '2027-01-13T09:00:00+07:00', end: '2027-02-24T02:59:00+07:00' }),
    ev({ title: 'New Furniture Set: Everfortune', start: '2027-01-13T09:00:00+07:00', end: '2027-02-24T02:59:00+07:00' })
  ];

  const first = applyAiEvents(items, { game: 'pp', ver: 'x', events: futureEvents, url: URL_CAL, by: 'sonnet' });
  assert.deepEqual(first, { added: 3, filled: 0 });
  assert.equal(items.length, 3);

  // banner for Everfortune arrives on a later run
  items.push({
    id: 'pp-post-everfortune',
    game: 'pp',
    kind: 'banner',
    bannerType: 'furniture',
    title: 'Everfortune',
    titleEn: 'Limited-Time Starsea Call: Everfortune furniture set now available for a limited time!',
    start: '2027-01-13T00:00:00+07:00',
    end: '2027-02-24T04:59:00+07:00',
    src: 'official'
  });

  const second = applyAiEvents(items, { game: 'pp', ver: 'x', events: futureEvents, url: URL_CAL, by: 'sonnet' });
  assert.deepEqual(second, { added: 0, filled: 0 });
  assert.deepEqual(
    items.map(i => i.id),
    [
      'pp-cal-x-newoutfitswildbloompromenadewildbloomsau',
      'pp-cal-x-newoutfitseverblisseverjoy',
      'pp-post-everfortune'
    ]
  );
});

test('case B: does not match partial name overlap, far dates, or titles with no remaining proper name', () => {
  const items = [
    {
      id: 'pp-post-partial',
      game: 'pp',
      kind: 'banner',
      titleEn: 'Limited-Time Starsea Call: The Astral Dreamseeker outfit is now available!',
      start: '2026-12-03T23:00:00+07:00',
      end: '2027-01-13T04:59:00+07:00',
      src: 'official'
    },
    {
      id: 'pp-post-far',
      game: 'pp',
      kind: 'banner',
      titleEn: 'Limited-Time Starsea Call: Sprouting Star furniture set now available!',
      start: '2026-12-03T23:00:00+07:00',
      end: '2027-01-20T04:59:00+07:00',
      src: 'official'
    }
  ];
  const events = [
    ev({ title: 'New Outfits: Astral Dreamseeker & Galactic Dreamseeker', start: '2026-12-04T09:00:00+07:00', end: '2027-01-13T02:59:00+07:00' }),
    ev({ title: 'New Furniture Set: Sprouting Star', start: '2026-12-04T09:00:00+07:00', end: '2027-01-05T02:59:00+07:00' }),
    ev({ title: 'New Outfits', start: '2026-12-04T09:00:00+07:00', end: '2027-01-13T02:59:00+07:00' })
  ];

  const res = applyAiEvents(items, { game: 'pp', ver: 'x', events, url: URL_CAL, by: 'sonnet' });
  assert.deepEqual(res, { added: 3, filled: 0 });
  assert.equal(items.length, 5);
});

test('keeps two different ordinary events separate and preserves absent calendar items', () => {
  const items = [
    {
      id: 'gi-cal-7.3-absent',
      game: 'gi',
      kind: 'event',
      title: 'Absent Calendar Event',
      start: '2026-12-20T09:00:00+07:00',
      end: '2026-12-30T02:59:00+07:00',
      src: 'official'
    },
    {
      id: 'gi-ann-101',
      game: 'gi',
      kind: 'event',
      title: 'Lantern Rite',
      titleEn: 'Lantern Rite',
      start: '2026-12-23T09:00:00+07:00',
      end: '2027-01-10T02:59:00+07:00',
      src: 'official'
    }
  ];

  const res = applyAiEvents(items, {
    game: 'gi',
    ver: '7.3',
    events: [ev({ title: 'Windblume Festival' })],
    url: URL_CAL,
    by: 'sonnet'
  });
  assert.deepEqual(res, { added: 1, filled: 0 });
  assert.deepEqual(items.map(i => i.id), ['gi-cal-7.3-absent', 'gi-ann-101', 'gi-cal-7.3-windblumefestival']);
});

test('case B: a name inside a longer word of the banner title is not a match', () => {
  const items = [{ id: 'pp-post-1', game: 'pp', kind: 'banner', bannerType: 'outfit', title: 'x', titleEn: 'Limited-Time Starsea Call: Cloud Waltz outfit is now available!', start: '2026-12-03T23:00:00+07:00', end: '2027-01-05T04:59:00+07:00', src: 'official' }];
  const r = applyAiEvents(items, { game: 'pp', ver: undefined, events: [{ title: 'New Furniture Set: Star', start: '2026-12-04T09:00:00+07:00', end: '2027-01-05T02:59:00+07:00', timed: false, rewards: [], summary: '' }], url: 'u', by: 'haiku' });
  assert.equal(r.added, 1);
  assert.equal(items.length, 2);
});

test('case A: a carried free reward also marks the notice as free', () => {
  const base = { game: 'gi', title: 'Ảo Cảnh Hiểm Ác', titleEn: 'Stygian Onslaught', start: '2026-12-23T09:00:00+07:00', end: '2027-01-26T02:59:00+07:00', src: 'official' };
  const items = [{ ...base, id: 'gi-ann-21168', kind: 'event', free: false }, { ...base, id: 'gi-cal-7.3-stygianonslaught', kind: 'endgame', reward: 'Primogem ×450', free: true, rewardBy: 'sonnet' }];
  applyAiEvents(items, { game: 'gi', ver: '7.3', events: [{ title: 'Stygian Onslaught', start: base.start, end: base.end, timed: false, rewards: [], summary: '' }], url: 'u', by: 'haiku' });
  assert.equal(items.length, 1);
  assert.equal(items[0].reward, 'Primogem ×450');
  assert.equal(items[0].free, true);
});

test('merge: a leftover calendar item turned into endgame gives way to its notice, without re-reading the calendar', () => {
  const base = { game: 'gi', title: 'Ảo Cảnh Hiểm Ác', titleEn: 'Stygian Onslaught', start: '2026-12-23T09:00:00+07:00', end: '2027-01-26T02:59:00+07:00', src: 'official' };
  const cal = { ...base, id: 'gi-cal-7.3-stygianonslaught', kind: 'endgame', reward: 'Primogem ×450', free: true };
  const rule = { ...base, id: 'gi-endgame-abyss', kind: 'endgame', title: 'La Hoàn Thâm Cảnh', titleEn: undefined, src: 'community' };
  const other = { ...base, id: 'gi-cal-7.3-overflowingfavor', kind: 'event', title: 'Overflowing Favor', titleEn: 'Overflowing Favor' };
  const notice = { ...base, id: 'gi-ann-21168', kind: 'event', free: false };
  const out = mergeItems([cal, { ...notice, kind: 'endgame' }, rule, other], { gi: { ok: true, items: [notice] } }, new Date('2026-12-23T12:00:00+07:00'));
  assert.deepEqual(out.map(i => i.id).sort(), ['gi-ann-21168', 'gi-cal-7.3-overflowingfavor', 'gi-endgame-abyss']);
  const s = out.find(i => i.id === 'gi-ann-21168');
  assert.equal(s.reward, 'Primogem ×450');
  assert.equal(s.free, true);
});

test('a paid event does not become free from the leftover calendar item', () => {
  const base = { game: 'gi', kind: 'event', start: '2026-12-23T09:00:00+07:00', end: '2027-01-26T02:59:00+07:00' };
  const items = [
    { ...base, id: 'gi-cal-7.3-stygianonslaught', title: 'Stygian Onslaught', reward: 'Primogem ×300', free: true },
    { ...base, id: 'gi-ann-21168', title: 'Ảo Cảnh Hiểm Ác', titleEn: 'Stygian Onslaught', src: 'official', paid: true }
  ];
  applyAiEvents(items, { game: 'gi', ver: '7.3', events: [ev()], url: URL_CAL, by: 'sonnet' });
  const it = items.find(i => i.id === 'gi-ann-21168');
  assert.equal(it.reward, undefined);
  assert.notEqual(it.free, true);
});
