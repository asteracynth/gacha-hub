import test from 'node:test';
import assert from 'node:assert/strict';
import {
  covers,
  carry,
  mergeItems,
  predictVersions,
  mergeCodes
} from '../../crawler/merge.mjs';

test('mergeItems deduplicates matching id and carries over missing metadata without overwriting fresh values', () => {
  const now = new Date('2026-06-15T12:00:00+07:00');
  const oldItems = [
    {
      id: 'gi-manual-1',
      game: 'gi',
      kind: 'event',
      title: 'Old Event',
      start: '2026-06-10T10:00:00+07:00',
      end: '2026-06-25T10:00:00+07:00',
      reward: 'Primogem ×420',
      free: true,
      note: 'Ghi chú thủ công',
      img: 'img/gi/old.webp',
      imgSrc: 'https://example.com/old.jpg',
      summary: 'Tóm tắt cũ'
    },
    {
      id: 'gi-ann-100',
      game: 'gi',
      kind: 'event',
      title: 'Crawler Event Old',
      start: '2026-06-11T10:00:00+07:00',
      end: '2026-06-25T10:00:00+07:00',
      reward: 'Primogem ×100',
      free: false,
      note: 'Ghi chú crawler không giữ lại',
      summary: 'Tóm tắt crawler cũ'
    }
  ];
  const results = {
    gi: {
      ok: true,
      items: [
        {
          id: 'gi-manual-1',
          game: 'gi',
          kind: 'event',
          title: 'New Event',
          start: '2026-06-10T10:00:00+07:00',
          end: '2026-06-26T10:00:00+07:00',
          src: 'official'
        },
        {
          id: 'gi-ann-100',
          game: 'gi',
          kind: 'event',
          title: 'Crawler Event Fresh',
          start: '2026-06-11T10:00:00+07:00',
          end: '2026-06-26T10:00:00+07:00',
          reward: 'Primogem ×400',
          free: true,
          src: 'official'
        }
      ]
    }
  };

  const merged = mergeItems(oldItems, results, now);
  assert.equal(merged.length, 2);

  const manual = merged.find(i => i.id === 'gi-manual-1');
  assert.equal(manual.title, 'New Event');
  assert.equal(manual.end, '2026-06-26T10:00:00+07:00');
  assert.equal(manual.reward, 'Primogem ×420');
  assert.equal(manual.free, true);
  assert.equal(manual.note, 'Ghi chú thủ công');
  assert.equal(manual.img, 'img/gi/old.webp');
  assert.equal(manual.imgSrc, 'https://example.com/old.jpg');
  assert.equal(manual.summary, 'Tóm tắt cũ');

  const crawlerEv = merged.find(i => i.id === 'gi-ann-100');
  assert.equal(crawlerEv.title, 'Crawler Event Fresh');
  assert.equal(crawlerEv.reward, 'Primogem ×400');
  assert.equal(crawlerEv.free, true);
  assert.equal(crawlerEv.note, undefined);
  assert.equal(crawlerEv.summary, 'Tóm tắt crawler cũ');
});

test('mergeItems drops items expired more than 2 days ago and keeps recent or active items', () => {
  const now = new Date('2026-06-15T12:00:00+07:00');
  const results = {
    gi: {
      ok: true,
      items: [
        { id: 'gi-expired-3d', game: 'gi', kind: 'event', title: 'Old 3d', start: '2026-06-01T10:00:00+07:00', end: '2026-06-12T11:59:00+07:00' },
        { id: 'gi-expired-exact-2d', game: 'gi', kind: 'event', title: 'Exact 2d', start: '2026-06-01T10:00:00+07:00', end: '2026-06-13T12:00:00+07:00' },
        { id: 'gi-recent-1d', game: 'gi', kind: 'event', title: 'Recent 1d', start: '2026-06-01T10:00:00+07:00', end: '2026-06-14T12:00:00+07:00' },
        { id: 'gi-active', game: 'gi', kind: 'event', title: 'Active', start: '2026-06-10T10:00:00+07:00', end: '2026-06-20T12:00:00+07:00' }
      ]
    }
  };

  const merged = mergeItems([], results, now);
  assert.deepEqual(merged.map(i => i.id), ['gi-recent-1d', 'gi-active']);
});

test('mergeItems keeps previous non-expired data when a game source fails', () => {
  const now = new Date('2026-06-15T12:00:00+07:00');
  const oldItems = [
    { id: 'ww-ann-active', game: 'ww', kind: 'event', title: 'Active WW', start: '2026-06-10T10:00:00+07:00', end: '2026-06-22T10:00:00+07:00' },
    { id: 'ww-ann-stale', game: 'ww', kind: 'event', title: 'Stale WW', start: '2026-06-01T10:00:00+07:00', end: '2026-06-10T10:00:00+07:00' }
  ];

  const merged = mergeItems(oldItems, { ww: { ok: false, items: [] } }, now);
  assert.deepEqual(merged.map(i => i.id), ['ww-ann-active']);
});

test('mergeItems drops rule items and withdrawn crawler items, replaces covered items, and preserves uncovered non-crawler items', () => {
  const now = new Date('2026-06-15T12:00:00+07:00');
  const oldItems = [
    { id: 'gi-v5.5-predicted', game: 'gi', kind: 'patch', title: 'Phiên bản 5.5', start: '2026-06-20T10:00:00+07:00', end: '2026-08-01T10:00:00+07:00', src: 'rule', predicted: true },
    { id: 'gi-ann-withdrawn', missed: 2, game: 'gi', kind: 'event', title: 'Withdrawn', start: '2026-06-10T10:00:00+07:00', end: '2026-06-25T10:00:00+07:00', src: 'official' },
    { id: 'gi-live-future', game: 'gi', kind: 'livestream', title: 'Livestream 5.5', start: '2026-06-18T19:00:00+07:00', end: '2026-06-18T21:00:00+07:00', src: 'official' },
    { id: 'gi-cal-festival', game: 'gi', kind: 'event', title: 'Windblume Festival', start: '2026-06-12T10:00:00+07:00', end: '2026-06-24T10:00:00+07:00', reward: 'Primogem ×1000', free: true }
  ];
  const results = {
    gi: {
      ok: true,
      items: [
        { id: 'gi-ann-festival', game: 'gi', kind: 'event', title: 'Lễ Hội Hoa Gió', titleEn: 'Windblume Festival', start: '2026-06-12T10:00:00+07:00', end: '2026-06-24T10:00:00+07:00', src: 'official' }
      ]
    }
  };

  const merged = mergeItems(oldItems, results, now);
  assert.deepEqual(merged.map(i => i.id), ['gi-live-future', 'gi-ann-festival']);
  assert.equal(merged.find(i => i.id === 'gi-ann-festival').reward, 'Primogem ×1000');
});

test('covers matches patches by version, overlapping banners by featured/type, and overlapping events by title', () => {
  assert.equal(
    covers(
      { game: 'gi', kind: 'patch', title: 'Phiên bản 7.3 "Thế Giới"' },
      { game: 'gi', kind: 'patch', title: 'Phiên bản 7.3' }
    ),
    true
  );
  assert.equal(
    covers(
      { game: 'gi', kind: 'patch', title: 'Phiên bản 7.4' },
      { game: 'gi', kind: 'patch', title: 'Phiên bản 7.3' }
    ),
    false
  );
  assert.equal(
    covers(
      { game: 'idv', kind: 'patch', title: 'Mùa 36' },
      { game: 'idv', kind: 'patch', title: 'Mùa 36 (dự kiến)' }
    ),
    true
  );

  const overlapBannerA = { game: 'hsr', kind: 'banner', bannerType: 'character', featured: ['Firefly'], start: '2026-06-01T10:00:00+07:00', end: '2026-06-21T10:00:00+07:00' };
  const overlapBannerB = { game: 'hsr', kind: 'banner', bannerType: 'character', featured: ['firefly'], start: '2026-06-02T10:00:00+07:00', end: '2026-06-20T10:00:00+07:00' };
  const laterBanner = { game: 'hsr', kind: 'banner', bannerType: 'character', featured: ['Firefly'], start: '2026-07-01T10:00:00+07:00', end: '2026-07-21T10:00:00+07:00' };
  assert.equal(covers(overlapBannerA, overlapBannerB), true);
  assert.equal(covers(overlapBannerA, laterBanner), false);
  assert.equal(
    covers(
      { game: 'hsr', kind: 'banner', bannerType: 'lightcone', featured: [], start: '2026-06-01T10:00:00+07:00', end: '2026-06-21T10:00:00+07:00' },
      { game: 'hsr', kind: 'banner', bannerType: 'lightcone', featured: [], start: '2026-06-02T10:00:00+07:00', end: '2026-06-20T10:00:00+07:00' }
    ),
    true
  );

  // Different game or kind never covers
  assert.equal(covers({ ...overlapBannerA, game: 'gi' }, overlapBannerB), false);
  assert.equal(covers({ ...overlapBannerA, kind: 'event' }, overlapBannerB), false);

  // carry preserves explicit free: false on old item
  const target = { id: 'hsr-ev-1' };
  carry(target, { id: 'hsr-ev-1', reward: 'Stellar Jade ×100', free: false, featured: ['Acheron'] });
  assert.equal(target.reward, 'Stellar Jade ×100');
  assert.equal(target.free, false);
  assert.deepEqual(target.featured, ['Acheron']);
});

test('predictVersions adds the next patch from cycle length and skips when next patch exists or no patch is active', () => {
  const now = new Date('2026-05-20T10:00:00+07:00');
  const items = [
    {
      id: 'gi-v5.4',
      game: 'gi',
      kind: 'patch',
      title: 'Phiên bản 5.4 "Test"',
      start: '2026-05-01T10:00:00+07:00',
      end: '2026-06-12T10:00:00+07:00',
      src: 'official'
    },
    // HSR already has its next patch announced within 24h of current end -> must not predict another
    {
      id: 'hsr-v4.7',
      game: 'hsr',
      kind: 'patch',
      title: 'Phiên bản 4.7',
      start: '2026-05-01T10:00:00+07:00',
      end: '2026-06-12T10:00:00+07:00',
      src: 'official'
    },
    {
      id: 'hsr-v4.8',
      game: 'hsr',
      kind: 'patch',
      title: 'Phiên bản 4.8',
      start: '2026-06-12T11:00:00+07:00',
      end: '2026-07-24T10:00:00+07:00',
      src: 'official'
    },
    // Patch without X.Y version number -> falls back to vnext
    {
      id: 'pp-launch',
      game: 'pp',
      kind: 'patch',
      title: 'Mùa Tuyết Rơi',
      start: '2026-05-01T10:00:00+07:00',
      end: '2026-06-12T10:00:00+07:00',
      src: 'official'
    },
    // Expired patch -> no active patch for ww
    {
      id: 'ww-v2.1',
      game: 'ww',
      kind: 'patch',
      title: 'Phiên bản 2.1',
      start: '2026-03-01T10:00:00+07:00',
      end: '2026-04-12T10:00:00+07:00',
      src: 'official'
    }
  ];

  const out = predictVersions(items, { gi: 42, hsr: 42, pp: 42, ww: 42 }, now);

  const giNext = out.find(i => i.id === 'gi-v5.5-predicted');
  assert.deepEqual(giNext, {
    id: 'gi-v5.5-predicted',
    game: 'gi',
    kind: 'patch',
    title: 'Phiên bản 5.5',
    start: '2026-06-12T10:00:00+07:00',
    end: '2026-07-24T10:00:00+07:00',
    predicted: true,
    src: 'rule',
    note: 'Dự đoán theo chu kỳ 42 ngày'
  });

  assert.equal(out.some(i => i.game === 'hsr' && i.predicted), false);

  const ppNext = out.find(i => i.id === 'pp-vnext-predicted');
  assert.equal(ppNext.title, 'Phiên bản tiếp theo');
  assert.equal(ppNext.start, '2026-06-12T10:00:00+07:00');
  assert.equal(ppNext.end, '2026-07-24T10:00:00+07:00');

  assert.equal(out.some(i => i.game === 'ww' && i.predicted), false);
});

test('mergeCodes preserves addedAt, drops expired codes, and keeps old non-expired codes on failure', () => {
  const now = new Date('2026-06-15T12:00:00Z');
  const oldCodes = [
    { game: 'gi', code: 'KNOWN', reward: 'Primogem ×60', expires: null, addedAt: '2026-06-01T00:00:00.000Z' },
    { game: 'zzz', code: 'KEEPME', reward: 'Polychrome ×50', expires: '2026-06-20T00:00:00Z', addedAt: '2026-06-02T00:00:00.000Z' },
    { game: 'zzz', code: 'OLDEXPIRED', reward: 'Polychrome ×50', expires: '2026-06-10T00:00:00Z', addedAt: '2026-06-01T00:00:00.000Z' }
  ];
  const results = {
    gi: {
      ok: true,
      codes: [
        { game: 'gi', code: 'KNOWN', reward: 'Primogem ×60', expires: null },
        { game: 'gi', code: 'FRESH', reward: 'Primogem ×100', expires: '2026-06-18T00:00:00Z' },
        { game: 'gi', code: 'DEAD', reward: 'Primogem ×100', expires: '2026-06-15T12:00:00Z' }
      ]
    },
    zzz: { ok: false, codes: [] }
  };

  const merged = mergeCodes(oldCodes, results, now);
  assert.deepEqual(
    merged.map(c => ({ game: c.game, code: c.code, addedAt: c.addedAt })),
    [
      { game: 'gi', code: 'KNOWN', addedAt: '2026-06-01T00:00:00.000Z' },
      { game: 'gi', code: 'FRESH', addedAt: '2026-06-15T12:00:00.000Z' },
      { game: 'zzz', code: 'KEEPME', addedAt: '2026-06-02T00:00:00.000Z' }
    ]
  );
});
