import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { extractBanners, applySummaryBanners, FAIL_RETRY_MS, FAIL_LONG_RETRY_MS } from '../../crawler/ai/banners.mjs';
import { mergeItems } from '../../crawler/merge.mjs';

const PATCH_48 = { start: '2026-12-23T10:00+07:00', end: '2027-02-01T05:00+07:00' };
const CTX_48 = {
  anchor: new Date(+new Date(PATCH_48.start) + 21 * 864e5),
  afterUpdate: new Date(+new Date(PATCH_48.start) + 5 * 36e5),
  window: [new Date(+new Date(PATCH_48.start) - 2 * 864e5), new Date(+new Date(PATCH_48.end) + 30 * 864e5)]
};
const fakePrepare = async () => ({ dir: null, files: ['p1.jpg'] });
const SUMMARY_URL = 'https://www.hoyolab.com/article/48000000';
const UNDATED_NOTE = 'Tên theo bài tổng quan livestream chính thức; ngày là dự kiến theo nửa phiên bản, chờ thông báo trong game';

const hsr48Raw = [
  { featured: 'Robin • Summeretto', type: 'character', phase: 1, start: null, end: null },
  { featured: 'Bạn Sẽ Đứng Dậy Cất Tiếng Hát', type: 'weapon', phase: 1, start: null, end: null },
  { featured: 'Aventurine • Waveflair', type: 'character', phase: 2, start: null, end: null },
  { featured: 'Ném Mùa Hè Vào Bọt Sóng', type: 'weapon', phase: 2, start: null, end: null }
];

const robinNotice = {
  id: 'hsr-ann-1400-robin-summeretto',
  game: 'hsr',
  kind: 'banner',
  bannerType: 'character',
  title: 'Giai Điệu Mùa Hè',
  featured: ['Robin • Summeretto'],
  start: '2026-12-23T10:00+07:00',
  end: '2027-01-13T10:59+07:00',
  src: 'official'
};

const robinLcNotice = {
  id: 'hsr-ann-1401-robin-lc',
  game: 'hsr',
  kind: 'banner',
  bannerType: 'lightcone',
  title: 'Ngược Dòng Ký Ức - Bạn Sẽ Đứng Dậy Cất Tiếng Hát',
  featured: [],
  start: '2026-12-23T10:00+07:00',
  end: '2027-01-13T10:59+07:00',
  src: 'official'
};

describe('extractBanners', () => {
  it('accepts undated phase 1/2 entries when both Haiku answers agree and caches null dates', async () => {
    const cache = {};
    let calls = 0;
    const ask = async () => { calls++; return { data: { banners: hsr48Raw } }; };
    const now = new Date('2026-12-20T00:00:00Z');
    const res = await extractBanners({ key: 'ban:hsr48', title: 'HSR 4.8', urls: ['u'], ctx: CTX_48, sharp: null, cache, now, ask, prepare: fakePrepare });
    assert.equal(res.ok, true);
    assert.equal(res.by, 'haiku');
    assert.equal(calls, 2);
    assert.equal(res.banners.length, 4);
    assert.deepEqual(res.banners[0], { featured: 'Robin • Summeretto', type: 'character', phase: 1, start: null, end: null });
    assert.equal(cache['ban:hsr48'].banners[2].phase, 2);
    assert.equal(cache['ban:hsr48'].banners[2].start, null);
    assert.equal(cache['ban:hsr48'].banners[2].end, null);
  });

  it('rejects a half-readable date and an undated entry without phase 1/2', async () => {
    const half = { featured: 'Robin • Summeretto', type: 'character', phase: 1, start: null, end: { day: 13, month: 1, hour: 10, minute: 59 } };
    const noPhase = { featured: 'Aventurine • Waveflair', type: 'character', phase: 0, start: null, end: null };
    const cache = {};
    const ask = async () => ({ data: { banners: [half, noPhase] } });
    const res = await extractBanners({ key: 'ban:bad', title: 'Bad', urls: ['u'], ctx: CTX_48, sharp: null, cache, now: new Date('2026-12-20T00:00:00Z'), ask, prepare: fakePrepare });
    assert.equal(res.ok, false);
    assert.equal(cache['ban:bad'].ok, false);
    assert.equal(cache['ban:bad'].fails, 1);
  });

  it('deduplicates same featured name keeping the first entry', async () => {
    const cache = {};
    const ask = async () => ({
      data: {
        banners: [
          { featured: 'Aventurine • Waveflair', type: 'character', phase: 2, start: null, end: null },
          { featured: 'Aventurine • Waveflair', type: 'character', phase: 1, start: null, end: null }
        ]
      }
    });
    const res = await extractBanners({ key: 'ban:dup', title: 'Dup', urls: ['u'], ctx: CTX_48, sharp: null, cache, ask, prepare: fakePrepare });
    assert.equal(res.ok, true);
    assert.equal(res.banners.length, 1);
    assert.equal(res.banners[0].phase, 2);
  });

  it('uses phase in signature so disagreement triggers Sonnet', async () => {
    const cache = {};
    const models = [];
    let haikuN = 0;
    const ask = async (model) => {
      models.push(model);
      if (models.length <= 2) {
        const phase = ++haikuN;
        return { data: { banners: [{ featured: 'Aventurine • Waveflair', type: 'character', phase, start: null, end: null }] } };
      }
      return { data: { banners: [{ featured: 'Aventurine • Waveflair', type: 'character', phase: 2, start: null, end: null }] } };
    };
    const res = await extractBanners({ key: 'ban:sig', title: 'Sig', urls: ['u'], ctx: CTX_48, sharp: null, cache, ask, prepare: fakePrepare });
    assert.equal(res.ok, true);
    assert.equal(res.by, 'sonnet');
    assert.equal(models.length, 3);
    assert.equal(res.banners[0].phase, 2);
  });

  it('backs off failures for 20 hours, then 7 days after 4 failures', async () => {
    const cache = {};
    let calls = 0;
    const ask = async () => { calls++; return { data: { banners: [] } }; };
    const t0 = new Date('2026-12-20T00:00:00Z');

    // Fails 1..3: retry after 20h
    for (let n = 1; n <= 3; n++) {
      const t = new Date(+t0 + (n - 1) * (FAIL_RETRY_MS + 1000));
      const r1 = await extractBanners({ key: 'ban:fail', title: 'Fail', urls: ['u'], ctx: CTX_48, sharp: null, cache, now: t, ask, prepare: fakePrepare });
      assert.equal(r1.ok, false);
      assert.equal(cache['ban:fail'].fails, n);
      const callsBefore = calls;
      const rCached = await extractBanners({ key: 'ban:fail', title: 'Fail', urls: ['u'], ctx: CTX_48, sharp: null, cache, now: new Date(+t + FAIL_RETRY_MS - 1000), ask, prepare: fakePrepare });
      assert.equal(rCached.ok, false);
      assert.equal(rCached.cached, true);
      assert.equal(calls, callsBefore);
    }

    // Fail 4: retry after 7 days
    const t4 = new Date(+t0 + 3 * (FAIL_RETRY_MS + 1000));
    await extractBanners({ key: 'ban:fail', title: 'Fail', urls: ['u'], ctx: CTX_48, sharp: null, cache, now: t4, ask, prepare: fakePrepare });
    assert.equal(cache['ban:fail'].fails, 4);
    const callsAfter4 = calls;

    const rWait = await extractBanners({ key: 'ban:fail', title: 'Fail', urls: ['u'], ctx: CTX_48, sharp: null, cache, now: new Date(+t4 + FAIL_RETRY_MS + 1000), ask, prepare: fakePrepare });
    assert.equal(rWait.cached, true);
    assert.equal(calls, callsAfter4);

    const rLongWait = await extractBanners({ key: 'ban:fail', title: 'Fail', urls: ['u'], ctx: CTX_48, sharp: null, cache, now: new Date(+t4 + FAIL_LONG_RETRY_MS - 1000), ask, prepare: fakePrepare });
    assert.equal(rLongWait.cached, true);
    assert.equal(calls, callsAfter4);

    await extractBanners({ key: 'ban:fail', title: 'Fail', urls: ['u'], ctx: CTX_48, sharp: null, cache, now: new Date(+t4 + FAIL_LONG_RETRY_MS + 1000), ask, prepare: fakePrepare });
    assert.ok(calls > callsAfter4);
    assert.equal(cache['ban:fail'].fails, 5);
  });

  it('does not cache AI call errors (network/limit/auth)', async () => {
    const cache = {};
    const ask = async () => { throw new Error('rate limit'); };
    const res = await extractBanners({ key: 'ban:err', title: 'Err', urls: ['u'], ctx: CTX_48, sharp: null, cache, now: new Date('2026-12-20T00:00:00Z'), ask, prepare: fakePrepare });
    assert.equal(res.ok, false);
    assert.equal(cache['ban:err'], undefined);
  });
});

describe('applySummaryBanners', () => {
  it('uses official phase 1 notice end as boundary, skips matched phase 1 character & light cone, predicts phase 2', () => {
    const items = [robinNotice, robinLcNotice];
    const r = applySummaryBanners(items, { game: 'hsr', ver: '4.8', banners: hsr48Raw, url: SUMMARY_URL, patch: PATCH_48 });
    assert.equal(r.added, 2);
    const added = items.filter(i => i.id.includes('-sum-'));
    assert.equal(added.length, 2);

    const charItem = added.find(i => i.bannerType === 'character');
    const lcItem = added.find(i => i.bannerType === 'lightcone');
    assert.equal(charItem.id, 'hsr-sum-4.8-aventurinewaveflair');
    assert.deepEqual(charItem.featured, ['Aventurine • Waveflair']);
    assert.equal(charItem.predicted, true);
    assert.equal(charItem.note, UNDATED_NOTE);
    assert.equal(+new Date(charItem.start), +new Date('2027-01-13T11:00+07:00'));
    assert.equal(+new Date(charItem.end), +new Date(PATCH_48.end));

    assert.equal(lcItem.id, 'hsr-sum-4.8-nemmuahevaobotsong');
    assert.equal(lcItem.weapon, 'Ném Mùa Hè Vào Bọt Sóng');
    assert.equal(lcItem.predicted, true);
    assert.equal(+new Date(lcItem.start), +new Date('2027-01-13T11:00+07:00'));
    assert.equal(+new Date(lcItem.end), +new Date(PATCH_48.end));
  });

  it('uses middle of the patch when no official phase 1 notice exists, and skips when patch is missing', () => {
    const items = [];
    const rNoPatch = applySummaryBanners(items, { game: 'hsr', ver: '4.8', banners: hsr48Raw, url: SUMMARY_URL });
    assert.equal(rNoPatch.added, 0);
    assert.equal(items.length, 0);

    const rMid = applySummaryBanners(items, { game: 'hsr', ver: '4.8', banners: hsr48Raw, url: SUMMARY_URL, patch: PATCH_48 });
    assert.equal(rMid.added, 4);
    const mid = new Date((+new Date(PATCH_48.start) + +new Date(PATCH_48.end)) / 2);
    const p1 = items.find(i => i.id === 'hsr-sum-4.8-robinsummeretto');
    const p2 = items.find(i => i.id === 'hsr-sum-4.8-aventurinewaveflair');
    assert.equal(+new Date(p1.start), +new Date(PATCH_48.start));
    assert.equal(+new Date(p1.end), +mid);
    assert.equal(+new Date(p2.start), +mid + 60e3);
    assert.equal(+new Date(p2.end), +new Date(PATCH_48.end));
  });

  it('ignores full-version banners (e.g. Ellen) when finding phase boundary', () => {
    const ellenFull = {
      id: 'zzz-ann-ellen',
      game: 'zzz',
      kind: 'banner',
      bannerType: 'character',
      title: 'Ellen',
      featured: ['Ellen'],
      start: PATCH_48.start,
      end: PATCH_48.end,
      src: 'official'
    };
    const items = [ellenFull];
    const zzzRaw = [{ featured: 'Jane Doe', type: 'character', phase: 2, start: null, end: null }];
    applySummaryBanners(items, { game: 'zzz', ver: '2.5', banners: zzzRaw, url: SUMMARY_URL, patch: PATCH_48 });
    const mid = new Date((+new Date(PATCH_48.start) + +new Date(PATCH_48.end)) / 2);
    const jane = items.find(i => i.id === 'zzz-sum-2.5-janedoe');
    assert.equal(+new Date(jane.start), +mid + 60e3);
  });

  it('picks the most common then earliest phase 1 end when several exist', () => {
    const early = '2027-01-12T10:59+07:00';
    const common = '2027-01-13T10:59+07:00';
    const items = [
      { ...robinNotice, id: 'a', end: early },
      { ...robinNotice, id: 'b', end: common },
      { ...robinNotice, id: 'c', end: common }
    ];
    applySummaryBanners(items, { game: 'hsr', ver: '4.8', banners: [hsr48Raw[2]], url: SUMMARY_URL, patch: PATCH_48 });
    const av = items.find(i => i.id === 'hsr-sum-4.8-aventurinewaveflair');
    assert.equal(+new Date(av.start), +new Date(common) + 60e3);
  });

  it('skips undated phase 2 entry if matching official notice exists in the same patch', () => {
    const items = [{
      id: 'hsr-ann-1500-aventurine-waveflair',
      game: 'hsr',
      kind: 'banner',
      bannerType: 'character',
      title: 'Chiến Thần Sóng',
      featured: ['Aventurine • Waveflair'],
      start: '2027-01-13T11:00+07:00',
      end: '2027-02-01T02:59+07:00',
      src: 'official'
    }];
    const r = applySummaryBanners(items, { game: 'hsr', ver: '4.8', banners: [hsr48Raw[2]], url: SUMMARY_URL, patch: PATCH_48 });
    assert.equal(r.added, 0);
  });

  it('keeps dated ZZZ-style entries unchanged (old cache entries without phase)', () => {
    const items = [];
    const dated = [{ featured: 'Miyabi', type: 'character', start: '2026-12-23T11:00+07:00', end: '2027-01-13T11:59+07:00' }];
    const r = applySummaryBanners(items, { game: 'zzz', ver: '2.5', banners: dated, url: SUMMARY_URL, patch: PATCH_48 });
    assert.equal(r.added, 1);
    assert.equal(items[0].predicted, undefined);
    assert.equal(items[0].note, 'Theo bài tổng quan livestream chính thức; giờ chính xác chờ thông báo banner trong game');
    assert.equal(items[0].start, '2026-12-23T11:00+07:00');
  });

  it('is idempotent when called twice for both undated and dated entries', () => {
    const items = [robinNotice, robinLcNotice];
    applySummaryBanners(items, { game: 'hsr', ver: '4.8', banners: hsr48Raw, url: SUMMARY_URL, patch: PATCH_48 });
    applySummaryBanners(items, { game: 'hsr', ver: '4.8', banners: hsr48Raw, url: SUMMARY_URL, patch: PATCH_48 });
    assert.equal(items.filter(i => i.id.includes('-sum-')).length, 2);

    const zItems = [];
    const dated = [{ featured: 'Miyabi', type: 'character', start: '2026-12-23T11:00+07:00', end: '2027-01-13T11:59+07:00' }];
    applySummaryBanners(zItems, { game: 'zzz', ver: '2.5', banners: dated, url: SUMMARY_URL, patch: PATCH_48 });
    applySummaryBanners(zItems, { game: 'zzz', ver: '2.5', banners: dated, url: SUMMARY_URL, patch: PATCH_48 });
    assert.equal(zItems.length, 1);
  });
});

describe('mergeItems with summary banners', () => {
  it('carries predicted -sum- items while no official notice exists, and drops them when notices arrive', () => {
    const items = [robinNotice, robinLcNotice];
    applySummaryBanners(items, { game: 'hsr', ver: '4.8', banners: hsr48Raw, url: SUMMARY_URL, patch: PATCH_48 });
    const now = new Date('2026-12-25T00:00+07:00');

    // Run where summary is not read and only phase 1 official notices come back
    const carried = mergeItems(items, { hsr: { ok: true, items: [robinNotice, robinLcNotice] } }, now);
    assert.ok(carried.some(i => i.id === 'hsr-sum-4.8-aventurinewaveflair'));
    assert.ok(carried.some(i => i.id === 'hsr-sum-4.8-nemmuahevaobotsong'));

    // Run where Aventurine • Waveflair and its light cone official notices arrive
    const avNotice = {
      id: 'hsr-ann-1500-aventurine-waveflair',
      game: 'hsr',
      kind: 'banner',
      bannerType: 'character',
      title: 'Chiến Thần Sóng',
      featured: ['Aventurine • Waveflair'],
      start: '2027-01-13T11:00+07:00',
      end: '2027-02-01T02:59+07:00',
      src: 'official'
    };
    const avLcNotice = {
      id: 'hsr-ann-1501-aventurine-lc',
      game: 'hsr',
      kind: 'banner',
      bannerType: 'lightcone',
      title: 'Ngược Dòng Ký Ức - Ném Mùa Hè Vào Bọt Sóng',
      featured: [],
      start: '2027-01-13T11:00+07:00',
      end: '2027-02-01T02:59+07:00',
      src: 'official'
    };
    const replaced = mergeItems(carried, { hsr: { ok: true, items: [robinNotice, robinLcNotice, avNotice, avLcNotice] } }, now);
    assert.ok(!replaced.some(i => i.id.includes('-sum-')));
    assert.ok(replaced.some(i => i.id === avNotice.id));
    assert.ok(replaced.some(i => i.id === avLcNotice.id));
    assert.equal(replaced.find(i => i.id === avNotice.id).note, undefined);
  });
});

describe('undated banners over several runs', () => {
  const NOW = new Date('2026-12-24T07:00:00Z');
  const ellen = { id: 'hsr-ann-1433-ellen', game: 'hsr', kind: 'banner', bannerType: 'character', title: 'Đừng Làm Phiền Biển Sâu', featured: ['Ellen'], start: PATCH_48.start, end: '2027-02-01T02:59+07:00', src: 'official' };
  const ellenLc = { ...ellen, id: 'hsr-ann-1433-lc', bannerType: 'lightcone', title: 'Định Hình Năm Tháng - Vui Lòng Không Xếp Lịch Vào Ngày Mưa', featured: [] };
  const notices = [ellen, ellenLc, robinNotice, robinLcNotice];
  const add = (items, now = NOW) => applySummaryBanners(items, { now, game: 'hsr', ver: '4.8', banners: hsr48Raw, url: SUMMARY_URL, patch: PATCH_48 });
  const sums = items => items.filter(i => /-sum-/.test(i.id));
  const merge = (old, fresh, now = NOW) => mergeItems(old, { hsr: { ok: true, items: fresh } }, now);

  it('banners running for the whole version do not remove the predicted second half', () => {
    const first = [...notices]; add(first);
    assert.equal(sums(first).length, 2);
    assert.equal(sums(merge(first, notices)).length, 2);
  });
  it('the second half notice replaces them, even with a shorter light cone name', () => {
    const first = [...notices]; add(first);
    const p2 = [{ ...robinNotice, id: 'hsr-ann-1500-a', title: 'Lướt Trên Con Sóng Dát Vàng', featured: ['Aventurine - Waveflair'], start: '2027-01-13T11:00+07:00', end: ellen.end }, { ...robinLcNotice, id: 'hsr-ann-1500-b', title: 'Ngược Dòng Ký Ức - Ném Mùa Hè', start: '2027-01-13T11:00+07:00', end: ellen.end }];
    const next = merge(first, [...notices, ...p2]); add(next);
    assert.equal(sums(next).length, 0);
    assert.equal(next.length, 6);
  });
  it('the estimate stays when the first half notices are gone', () => {
    const first = [...notices]; add(first);
    const later = merge(first, [ellen, ellenLc], new Date('2027-01-16T00:00:00Z')); add(later, new Date('2027-01-16T00:00:00Z'));
    assert.equal(sums(later).length, 2);
    for (const i of sums(later)) assert.equal(+new Date(i.start), +new Date('2027-01-13T11:00+07:00'));
  });
  it('zeros instead of null, and a whole-version section, are read', async () => {
    const zero = { after_update: false, day: 0, month: 0, hour: 0, minute: 0 };
    const banners = [...hsr48Raw.map(b => ({ ...b, start: zero, end: zero })), { featured: 'Ellen', type: 'character', phase: 3, start: null, end: null }];
    const res = await extractBanners({ key: 'k', title: 't', urls: ['u'], ctx: CTX_48, sharp: null, cache: {}, now: NOW, ask: async () => ({ data: { banners } }), prepare: fakePrepare });
    assert.equal(res.ok, true);
    const items = []; applySummaryBanners(items, { now: NOW, game: 'hsr', ver: '4.8', banners: res.banners, url: SUMMARY_URL, patch: PATCH_48 });
    const e = items.find(i => i.featured[0] === 'Ellen');
    assert.deepEqual([+new Date(e.start), +new Date(e.end)], [+new Date(PATCH_48.start), +new Date(PATCH_48.end)]);
    assert.equal(items.length, 5);
  });
});
