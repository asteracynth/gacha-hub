// Daily crawl: official sources → data/*.json. No AI yet (step 3).
// A source that fails leaves that game's previous data untouched and is reported in health.json.
import { readFile, writeFile, rename } from 'node:fs/promises';
import { crawlAnn } from './sources/hoyo-ann.mjs';
import { crawlHoyolab } from './sources/hoyolab.mjs';
import { crawlWikiCodes } from './sources/wiki-codes.mjs';
import { crawlHoyoCodes } from './sources/hoyo-codes.mjs';
import { crawlGameta } from './sources/gameta.mjs';
import { crawlSteam } from './sources/steam.mjs';
import { findPortrait, findWikiAlias, PORTRAIT_VERSION } from './sources/wiki-images.mjs';
import { enrichAliases } from './alias.mjs';
import { mergeItems, mergeCodes, gatherCodes, predictVersions, mergeUpcoming, extendSeasonPatch, estimateUpcomingDates, stampAnnounced } from './merge.mjs';
import { localizeImages, pruneImages } from './images.mjs';
import { log, isoVN, http, stripInternalKeys } from './lib/util.mjs';
import { dueGames, patchStartsFromItems, isScheduledRun, recordRun } from './lib/schedule.mjs';
import { crawlKuro } from './sources/kuro.mjs';
import { crawlRiot } from './sources/riot.mjs';
import { crawlIdv } from './sources/idv.mjs';
import { sourceWarning, gameHealth } from './lib/health.mjs';
import { endgameItems, livestreamItems, zzzEndgame, hsrEndgame } from './rules.mjs';
import { aiAvailable, askJson, pruneAiCache, setAiBudget } from './ai/claude.mjs';
import { extractPictures, keyOf, getCachedExtraction } from './ai/extract.mjs';
import { extractBanners, applySummaryBanners } from './ai/banners.mjs';
import { applyAiEvents } from './ai/apply.mjs';
import { suggestGames } from './sources/suggest.mjs';
import { summarize, summarizeNews, readNewsCache } from './ai/summarize.mjs';
import { translateTitles, applyViTitles } from './ai/titles.mjs';
import { pickNews, mergeNews } from './sources/news.mjs';
import { crawlUpcoming, crawlWikiUpcoming, filterReleasedUpcoming, rememberReleased } from './sources/upcoming.mjs';
import { LEAK_SOURCES, crawlNanoka, crawlTelegramLeaks } from './sources/leaks.mjs';
import { imageRank, isFinalImage, betterImage, RANK } from './lib/img-rank.mjs';
let sharp = null; try { sharp = (await import('sharp')).default; } catch {}

const D = p => new URL(`../data/${p}`, import.meta.url);
const read = async (p, fb) => { try { return JSON.parse(await readFile(D(p), 'utf8')); } catch { return fb; } };
// written aside then renamed: a run cut by the step timeout never leaves half a file
const write = async (p, v) => { await writeFile(D(p + '.tmp'), JSON.stringify(v, null, 1) + '\n'); await rename(D(p + '.tmp'), D(p)); };
setAiBudget(Number(process.env.AI_BUDGET_MS) || 6 * 60e3);
const now = new Date();

const feed = await read('feed.json', { items: [], codes: [], upcoming: [] });
const offline = await read('offline.json', { prices: [], news: [], suggestions: [] });
const prefs = await read('prefs.json', { wishlist: [], newsGames: [] });
const health = await read('health.json', { games: {} });
const state = await read('state.json', { hoyolabSeen: {}, steamIds: {}, telegramSeen: {} });
state.telegramSeen = state.telegramSeen && typeof state.telegramSeen === 'object' ? state.telegramSeen : {};
const newsData = await read('news.json', { updatedAt: null, items: [] });
const aiCache = await read('ai-cache.json', {});
const summarizedNews = new Set([
  ...Object.keys(aiCache).filter(k => k.startsWith('news:') && readNewsCache(aiCache[k])).map(k => k.slice(5)),
  ...(Array.isArray(newsData.items) ? newsData.items.filter(n => n && n.id && n.summary).map(n => n.id) : [])
]);
const recognizedHoyolab = new Set();
for (const k of Object.keys(aiCache)) {
  if (!k.startsWith('offchar:')) continue;
  const id = k.split(':').slice(2).join(':');
  if (id) {
    recognizedHoyolab.add(id);
    const pm = id.match(/-post-(\d+)$/);
    if (pm) recognizedHoyolab.add(pm[1]);
  }
}
for (const u of (feed.upcoming || [])) {
  const m = String(u?.url || '').match(/hoyolab\.com\/article\/(\d+)/i);
  if (m) {
    recognizedHoyolab.add(m[1]);
    if (u.game) recognizedHoyolab.add(`${u.game}-post-${m[1]}`);
  }
}

// posts the AI read without finding a name (before the profile-card rule) get their text read once more; then never again
state.hoyolabTextRetried = Array.isArray(state.hoyolabTextRetried) ? state.hoyolabTextRetried : [];
const retryText = new Set();
for (const k of Object.keys(aiCache)) {
  const pm = k.match(/^offchar:[a-z]+:[a-z]+-post-(\d+)$/);
  if (pm && Array.isArray(aiCache[k]?.names) && !aiCache[k].names.length && !state.hoyolabTextRetried.includes(pm[1])) retryText.add(pm[1]);
}
// and the posts of stored characters whose picture is an NPC or unknown (the profile card may be in the full text)
for (const u of (feed.upcoming || [])) {
  const pm = String(u?.url || '').match(/hoyolab\.com\/article\/(\d+)/i);
  if (pm && imageRank(u) === RANK.NONE && !state.hoyolabTextRetried.includes(pm[1])) retryText.add(pm[1]);
}

const SOURCES = {
  gi: [['Thông báo trong game', g => crawlAnn(g), { expectsItems: true }], ['HoYoLAB', g => crawlHoyolab(g, { seen: new Set(state.hoyolabSeen[g] || []), summarized: summarizedNews, recognized: recognizedHoyolab, retryText })], ['Wiki (code)', g => crawlWikiCodes(g), { codes: 'wiki' }], ['HoYo Codes', g => crawlHoyoCodes(g), { codes: 'hoyo-codes' }]],
  zzz: [['Thông báo trong game', g => crawlAnn(g), { expectsItems: true }], ['HoYoLAB', g => crawlHoyolab(g, { seen: new Set(state.hoyolabSeen[g] || []), summarized: summarizedNews, recognized: recognizedHoyolab, retryText })], ['Wiki (code)', g => crawlWikiCodes(g), { codes: 'wiki' }], ['HoYo Codes', g => crawlHoyoCodes(g), { codes: 'hoyo-codes' }]],
  hsr: [['Thông báo trong game', g => crawlAnn(g), { expectsItems: true }], ['HoYoLAB', g => crawlHoyolab(g, { seen: new Set(state.hoyolabSeen[g] || []), summarized: summarizedNews, recognized: recognizedHoyolab, retryText })], ['Wiki (code)', g => crawlWikiCodes(g), { codes: 'wiki' }], ['HoYo Codes', g => crawlHoyoCodes(g), { codes: 'hoyo-codes' }]],
  pp: [['HoYoLAB', g => crawlHoyolab(g, { seen: new Set(state.hoyolabSeen[g] || []), summarized: summarizedNews, recognized: recognizedHoyolab, retryText })], ['HoYo Codes', g => crawlHoyoCodes(g), { codes: 'hoyo-codes' }], ['gameta.gg', g => crawlGameta(g), { expectsItems: true }]],
  ww: [['Kuro Games', () => crawlKuro(), { expectsItems: true }]],
  tft: [['Riot Games', () => crawlRiot(), { expectsItems: true }]],
  idv: [['Identity V (chính thức + wiki)', () => crawlIdv(), { expectsItems: true }]]
};

const force = /^(1|true|yes)$/i.test(String(process.env.CRAWL_FORCE || '').trim());
const only = String(process.env.CRAWL_ONLY || '').trim();
state.lastGameRun = state.lastGameRun && typeof state.lastGameRun === 'object' ? state.lastGameRun : {};
const scheduled = isScheduledRun(process.env);
const dueList = dueGames(prefs, state.lastGameRun, now, { force, only, games: [...Object.keys(SOURCES), 'steam'], patchStarts: patchStartsFromItems(feed.items), lastScheduledRun: scheduled ? state.lastScheduledRun : null });
const due = new Set(dueList);
if (!due.size) {
  log('không có game nào đến hạn cào, bỏ qua');
  process.exit(0);
}
log('game đến hạn cào:', dueList.join(', '));
const crawledOk = new Set();

const viTitles = {}, floatRes = {}, itemRes = {}, codeRes = {}, articles = [], covers = {}, calendars = {}, livestreams = {}, summaries = {}, eventPages = [];
for (const [game, list] of Object.entries(SOURCES)) {
  if (!due.has(game)) continue;
  const ok = [], bad = [], warned = [], notes = [];
  let items = [];
  const codeRuns = [], read = new Set();
  for (const [name, fn, opts] of list) {
    try {
      const r = await fn(game);
      ok.push(name);
      const warnMsg = sourceWarning(r, opts);
      if (warnMsg) { warned.push({ name, msg: warnMsg }); log('CẢNH BÁO', game, name, warnMsg); }
      if (r.items) items.push(...r.items);
      if (r.floating) floatRes[game] = r.floating;
      if (r.viTitles) viTitles[game] = r.viTitles;
      if (opts?.codes) codeRuns.push({ source: opts.codes, healthy: !warnMsg, codes: r.codes || [], answered: true });
      for (const id of r.readIds || []) read.add(id);
      if (r.articles) articles.push(...r.articles);
      if (r.covers) covers[game] = r.covers;
      if (r.calendars) calendars[game] = r.calendars;
      if (r.livestreams) livestreams[game] = r.livestreams;
      if (r.summaries) summaries[game] = r.summaries;
      if (r.pages) eventPages.push(...r.pages.map(p => ({ game, ...p })));
      if (r.seenIds) state.hoyolabSeen[game] = r.seenIds.slice(-300);
      if (r.textRetried?.length) state.hoyolabTextRetried = [...new Set([...state.hoyolabTextRetried, ...r.textRetried])];
      notes.push(`${name}: ${r.note}`);
      log('OK  ', game, name, r.note);
    } catch (e) {
      bad.push(name);
      if (opts?.codes) codeRuns.push({ source: opts.codes, healthy: false, codes: [] });
      notes.push(`${name} lỗi: ${e.message}`);
      log('LỖI ', game, name, e.message);
    }
  }
  // schedule data counts as fresh only when the main source worked
  const mainOk = ok.includes(list[0][0]);
  if (mainOk) crawledOk.add(game);
  if (game === 'pp') items = mergeGameta(items);
  itemRes[game] = { ok: mainOk && items.length > 0, items, read, partial: warned.some(w => w.name === list[0][0]) };
  if (codeRuns.some(r => r.answered)) codeRes[game] = { ok: true, ...gatherCodes(codeRuns) };
  const prev = health.games[game] || {};
  health.games[game] = {
    source: list.map(([n]) => n).join(' + '),
    status: gameHealth({ ok, bad, warned }).status,
    lastOk: ok.length ? now.toISOString() : prev.lastOk || null,
    lastRun: now.toISOString(),
    note: gameHealth({ ok, bad, warned }).note,
    detail: notes
  };
}
// games without a crawler yet, disabled, or not due yet keep their previous data untouched
const dueGacha = Object.keys(SOURCES).filter(g => due.has(g));
const keptItems = (feed.items || []).filter(i => !due.has(i.game));
const dueOldItems = (feed.items || []).filter(i => due.has(i.game));

extendSeasonPatch(dueOldItems); // before the merge: a season still running must not be dropped as ended
let items = dueGacha.length ? mergeItems(dueOldItems, itemRes, now).filter(i => !/^tft-v\d/.test(i.id)) : []; // TFT is tracked by Set now, not by patch
// Identity V: only seasons and events are tracked (essence banners run all season)
if (due.has('idv')) {
  items = items.filter(i => !(i.game === 'idv' && i.kind === 'banner'));
  feed.upcoming = (feed.upcoming || []).filter(u => u.game !== 'idv');
}
// a version name still in English (announced on HoYoLAB before the in-game notice) gets its official
// Vietnamese name from a Vietnamese post of the official account: 'Phiên Bản 7.3 "Thế Giới Mà Cô Ấy Yêu Thương"'
for (const p of items.filter(i => i.kind === 'patch' && viTitles[i.game])) {
  const v = (p.title.match(/\d+\.\d+/) || [])[0], cur = (p.title.match(/"([^"]+)"/) || [])[1];
  if (!v || !cur || /[à-ỹđ]/i.test(cur)) continue;
  const vi = viTitles[p.game].map(t => (t.match(new RegExp(`Phiên Bản ${v.replace('.', '\\.')}\\s*["“]([^"”]+)["”]`, 'i')) || [])[1]).find(Boolean);
  if (vi) { p.titleEn = p.titleEn || cur; p.title = p.title.replace(`"${cur}"`, `"${vi}"`); }
}
const dueCycles = Object.fromEntries(Object.entries({ gi: 42, zzz: 42, ww: 42, hsr: 42 }).filter(([g]) => due.has(g)));
items = predictVersions(items, dueCycles, now);
// sample data from the old artifact is replaced by rules and real sources
items = items.filter(i => i.src !== 'sample');
for (const e of endgameItems(now).filter(i => due.has(i.game))) { items = items.filter(i => i.id !== e.id); items.push(e); }
// ZZZ endgame from the wiki cycle pages, corrected by the version notice
if (due.has('zzz')) {
  // a mode the wiki did not answer for keeps its running cycle (items past their end were already dropped)
  try {
    const notice = articles.filter(a => a.id.startsWith('zzz-ann-')).map(a => a.text).join('\n'), eg = await zzzEndgame(notice, now);
    if (eg.length) { items = items.filter(i => !(i.game === 'zzz' && i.kind === 'endgame' && (!i.id.startsWith('zzz-endgame-') || eg.some(e => e.id === i.id)))); items.push(...eg); }
  }
  catch (e) { log('LỖI  endgame ZZZ', e.message); }
}
// Honkai: Star Rail endgame from the wiki season pages (kept as it was when the wiki is unreachable)
if (due.has('hsr')) {
  try { const eg = await hsrEndgame(now); items = [...items.filter(i => !eg.some(e => e.id === i.id)), ...eg]; }
  catch (e) { log('LỖI  endgame HSR', e.message); }
}
for (const [game, list] of Object.entries(livestreams)) for (const l of list) {
  const id = `${game}-live-${l.ver}`;
  items = items.filter(i => i.id !== id);
  items.push({ id, game, kind: 'livestream', title: `Livestream ${l.ver}`, start: isoVN(l.start), end: isoVN(new Date(+l.start + 2 * 36e5)), src: 'official', url: l.url });
}
for (const l of livestreamItems(items, now).filter(i => due.has(i.game))) { items = items.filter(i => i.id !== l.id); items.push(l); }

// ---- news feed: curated noteworthy posts from crawled articles (due games only) ----
let newsItems = Array.isArray(newsData.items) ? newsData.items : [];
if (dueGacha.length) {
  const pickedNews = pickNews(articles, { now });
  newsItems = mergeNews(newsItems, pickedNews, due, { now });
}

// ---- AI: version event calendars (gi, zzz) and the WuWa event page; Haiku x2, Sonnet as referee ----
if (dueGacha.length) {
  const ai = { status: 'off', done: [], failed: [] };
  const jobs = [];
  for (const [game, list] of Object.entries(calendars)) for (const c of list) if (c.images.length) jobs.push({ game, ...c });
  for (const p of eventPages) if (p.images.length) jobs.push(p);
  if (!aiAvailable() || !sharp) ai.status = !sharp ? 'thiếu sharp' : 'chưa có CLAUDE_CODE_OAUTH_TOKEN';
  else {
    ai.status = 'ok';
    let fresh = 0;
    for (const j of jobs) {
      const key = keyOf(j.images);
      const cached = getCachedExtraction(aiCache, key, { title: j.title, urls: j.images, now });
      if (!cached && fresh >= 4) continue; // keep each run small: plan quota is shared with chat
      if (!cached) fresh++;
      const patch = items.find(i => i.game === j.game && i.kind === 'patch' && j.ver && (i.title.match(/\d+\.\d+/) || [])[0] === j.ver);
      const anchor = patch ? new Date(patch.start) : new Date(j.created || now);
      const ctx = { anchor: new Date(+anchor + 20 * 864e5), window: patch ? [new Date(+new Date(patch.start) - 20 * 864e5), new Date(+new Date(patch.end) + 20 * 864e5)] : [new Date(+anchor - 30 * 864e5), new Date(+anchor + 90 * 864e5)] };
      try {
        const res = await extractPictures({ key, title: j.title, urls: j.images, ctx, sharp, cache: aiCache, now });
        await write('ai-cache.json', aiCache);
        if (!res.ok) { ai.failed.push(`${j.title}: ${res.tries.map(t => `${t.model} ${t.problems.slice(0, 2).join(', ')}`).join(' | ')}${res.cached ? ' (đã cache lỗi, thử lại sau)' : ''}`); continue; }
        const r = applyAiEvents(items, { game: j.game, ver: j.ver, events: res.events, url: j.url, by: res.by });
        ai.done.push(`${j.title}: ${res.events.length} event, thêm ${r.added}, điền quà ${r.filled} (${res.cached ? 'đã đọc trước đó' : res.by})`);
        log('AI ', j.title, res.cached ? '(cache)' : res.by, `${res.events.length} event, +${r.added}, quà ${r.filled}`);
      } catch (e) { ai.failed.push(`${j.title}: ${e.message}`); log('LỖI  AI', j.title, e.message); }
    }
  }
  // livestream summaries: the whole banner plan of the version, read once per post (cached)
  if (ai.status === 'ok') for (const [game, list] of Object.entries(summaries)) for (const j of list) {
    const patch = items.find(i => i.game === game && i.kind === 'patch' && j.ver && (i.title.match(/\d+\.\d+/) || [])[0] === j.ver);
    if (!patch || new Date(patch.end) < now) continue; // only the current or the next version
    const ps = new Date(patch.start), pe = new Date(patch.end);
    const ctx = { anchor: new Date(+ps + 21 * 864e5), afterUpdate: new Date(+ps + 5 * 36e5), window: [new Date(+ps - 2 * 864e5), new Date(+pe + 30 * 864e5)] };
    try {
      const res = await extractBanners({ key: 'ban:' + keyOf(j.images), title: j.title, urls: j.images, ctx, sharp, cache: aiCache, now });
      await write('ai-cache.json', aiCache);
      if (!res.ok) {
        if (res.cached) ai.done.push(`${j.title}: chờ thử lại`);
        else ai.failed.push(`${j.title}: ${res.tries.map(t => `${t.model} ${t.problems.slice(0, 2).join(', ')}`).join(' | ')}`);
        continue;
      }
      const r = applySummaryBanners(items, { game, ver: j.ver, banners: res.banners, url: j.url, patch: { start: patch.start, end: patch.end }, now });
      ai.done.push(`${j.title}: ${res.banners.length} banner, thêm ${r.added} (${res.cached ? 'đã đọc trước đó' : res.by})`);
      log('AI ', j.title, res.cached ? '(cache)' : res.by, `${res.banners.length} banner, +${r.added}`);
    } catch (e) { ai.failed.push(`${j.title}: ${e.message}`); log('LỖI  AI', j.title, e.message); }
  }
  // short Vietnamese summaries of events (official Vietnamese text first)
  if (ai.status === 'ok') {
    const text = Object.fromEntries(articles.map(a => [a.id, a.vi || a.text]));
    const entries = items.filter(i => i.kind === 'event' && new Date(i.end) > now).map(i => ({ id: i.id, title: i.title, text: i._text || text[i.id] || '' })).filter(e => e.text);
    if (entries.length) {
      try { const r = await summarize(entries, aiCache); await write('ai-cache.json', aiCache); for (const i of items) if (r.summaries[i.id]) i.summary = r.summaries[i.id]; ai.summaries = `${Object.keys(r.summaries).length} event có tóm tắt, mới ${r.done} (Sonnet ${r.sonnet}), lỗi ${r.failed}, chờ ${r.waiting}`; log('AI tóm tắt:', ai.summaries); }
      catch (e) { ai.failed.push('tóm tắt: ' + e.message); }
    }
  }
  // short Vietnamese summaries of news articles (Haiku only, cached by news:<id>, max 8 new/run)
  if (newsItems.length) {
    for (const n of newsItems) {
      const cached = readNewsCache(aiCache[`news:${n.id}`]);
      if (cached) n.summary = cached;
    }
    const textById = Object.fromEntries(articles.map(a => [a.id, a.vi || a.text || '']));
    const newsEntries = newsItems
      .filter(n => due.has(n.game) && (readNewsCache(aiCache[`news:${n.id}`]) || (textById[n.id] || n.summary || '').length >= 25))
      .map(n => ({ id: n.id, title: n.title, text: textById[n.id] || n.summary || '' }));
    if (aiAvailable() && newsEntries.length) {
      try {
        const nr = await summarizeNews(newsEntries, aiCache, { max: 8, now });
        for (const n of newsItems) if (nr.summaries[n.id]) n.summary = nr.summaries[n.id];
        ai.newsSummaries = `${Object.keys(nr.summaries).length} tin có tóm tắt, mới ${nr.done}, lỗi ${nr.failed}, chờ ${nr.waiting}`;
        log('AI tóm tắt tin:', ai.newsSummaries);
      } catch (e) { ai.failed.push('tóm tắt tin: ' + e.message); log('LỖI  AI tóm tắt tin', e.message); }
    }
  }
  // Genshin: Stygian Onslaught is an endgame mode, not an ordinary event (also when read from a calendar picture)
  for (const i of items) if (i.game === 'gi' && /Stygian Onslaught|Ảo Cảnh Hiểm Ác/i.test(`${i.title} ${i.titleEn || ''}`)) { i.kind = 'endgame'; i.title = 'Ảo Cảnh Hiểm Ác'; i.titleEn = 'Stygian Onslaught'; i.recur = i.recur || 'Mở theo từng phiên bản'; }
  for (const i of items) if (i.kind === 'endgame') delete i.summary;
  health.ai = { ...ai, lastRun: now.toISOString() };
  await write('ai-cache.json', aiCache);
}
const keptCodes = (feed.codes || []).filter(c => !due.has(c.game));
const dueOldCodes = (feed.codes || []).filter(c => due.has(c.game));
const codes = [...keptCodes, ...(dueGacha.length ? mergeCodes(dueOldCodes, codeRes, now) : [])];

// version key art: the update notice banner, else the cover of an official post about that version
for (const p of items.filter(i => i.kind === 'patch' && i.game !== 'pp' && /upload-os-bbs\.hoyolab\.com/.test(i.imgSrc || ''))) { delete p.img; delete p.imgSrc; } // re-chosen every run
for (const p of items.filter(i => i.kind === 'patch' && !i.img && !i.imgSrc)) {
  const v = (p.title.match(/\d+\.\d+/) || [])[0];
  if (!v) continue;
  // only the version's own key art (update overview, trailer); a discussion or giveaway post cover is not it:
  // no art is better than a wrong one
  const hit = (covers[p.game] || []).filter(c => new RegExp(`(Version |V|Phiên Bản )${v.replace('.', '\\.')}\\b`, 'i').test(c.title)
    && /Update (Overview|Details|Introduction)|Version Update|Giới Thiệu Cập Nhật|Trailer|\bPV\b/i.test(c.title)
    && !/discussion|thảo luận|giveaway|Mối Duyên|Intertwined|share|chia sẻ|event|sự kiện/i.test(c.title))[0];
  if (hit) p.imgSrc = hit.cover;
}

// Petit Planet: the launch / season trailer cover is the version art
for (const p of items.filter(i => i.game === 'pp' && i.kind === 'patch' && !i.img && !i.imgSrc)) {
  const hit = (covers.pp || []).find(c => /PV Ra Mắt|Launch Trailer|Ra Mắt|Mùa \d|Season/i.test(c.title));
  if (hit) p.imgSrc = hit.cover;
}

// game icons (Google Play), refreshed monthly
const PLAY = { gi: 'com.miHoYo.GenshinImpact', zzz: 'com.HoYoverse.Nap', hsr: 'com.HoYoverse.hkrpgoversea', ww: 'com.kurogame.wutheringwaves.global', idv: 'com.netease.idv.googleplay', pp: 'com.HoYoverse.Planet', tft: 'com.riotgames.league.teamfighttactics' };
const games = await read('games.json', {});
for (const [g, id] of Object.entries(PLAY)) {
  if (!due.has(g)) continue;
  if (games[g]?.iconSrc && now - new Date(games[g].at || 0) < 30 * 864e5) continue;
  try { const h = await http(`https://play.google.com/store/apps/details?id=${id}&hl=en`, { as: 'text' }); const og = (h.match(/<meta property="og:image" content="([^"]+)"/) || [])[1]; if (og) games[g] = { iconSrc: og.replace(/=s\d+.*$/, '=s256'), at: now.toISOString() }; }
  catch (e) { log('icon lỗi', g, e.message); }
}
const iconRecs = Object.entries(games).filter(([g, v]) => due.has(g) && v?.iconSrc).map(([g, v]) => ({ game: 'icons', imgSrc: v.iconSrc, imgW: 192, _g: g }));

// Star Rail Warp banners: the notice has no picture, the HoYoLAB post of the same Warp phase does
if (due.has('hsr')) {
  for (const b of items.filter(i => i.game === 'hsr' && i.kind === 'banner' && !i.img && !i.imgSrc && i.warpVer)) {
    const hit = (covers.hsr || []).find(c => new RegExp(`Version ${b.warpVer.replace('.', '\\.')} Event Warp: Phase ${b.warpPhase}\\b`, 'i').test(c.title));
    if (hit) b.imgSrc = hit.cover;
  }
}
// Upcoming characters: official articles/banners, verified Fandom wikis, nanoka datamine, and Telegram leaks (due games only)
if (dueGacha.length) {
  const prevLeaks = health.leaks?.sources && typeof health.leaks.sources === 'object' ? health.leaks.sources : {};
  const leakSourcesHealth = { ...prevLeaks };
  const allBannerItems = [...keptItems, ...items];
  const seenBanners = [...(feed.items || []), ...allBannerItems];
  state.released = rememberReleased(state.released, { items: seenBanners, now });
  const incomingUpcoming = [];
  let releasedByGame = new Map();
  let rawWikiNames = new Map();
  let wikiErrors = [];
  let wikiRes = { upcoming: [], errors: [], checked: [], rawNamesByGame: new Map() };

  try {
    wikiRes = await crawlWikiUpcoming({
      due,
      now,
      enabled: LEAK_SOURCES.wiki,
      items: allBannerItems,
      released: state.released
    });
    rawWikiNames = wikiRes.rawNamesByGame || new Map();
    wikiErrors = wikiRes.errors || [];
    if (wikiErrors.length) for (const err of wikiErrors) log('LỖI  wiki upcoming', err);
    const wikiStatus = !LEAK_SOURCES.wiki ? 'off'
      : !wikiRes.checked.length ? 'skipped'
      : wikiErrors.length && !wikiRes.upcoming.length ? 'error'
      : wikiErrors.length ? 'warn' : 'ok';
    if (wikiStatus !== 'skipped') {
      leakSourcesHealth.wiki = {
        enabled: LEAK_SOURCES.wiki,
        status: wikiStatus,
        lastRun: now.toISOString(),
        count: wikiRes.upcoming.length,
        note: wikiErrors.join('; ')
      };
    }
  } catch (e) {
    wikiErrors = [e.message];
    leakSourcesHealth.wiki = { enabled: LEAK_SOURCES.wiki, status: 'error', lastRun: now.toISOString(), count: 0, note: e.message };
    log('LỖI  wiki upcoming', e.message);
  }

  let nanokaRes = { upcoming: [], releasedByGame: new Map(), errors: [], checked: [], status: 'skipped', note: '' };
  try {
    const wikiNamesForNanoka = new Map(rawWikiNames);
    for (const u of (feed.upcoming || [])) {
      if (!u || !due.has(u.game) || u.src !== 'wiki') continue;
      if (rawWikiNames.has(u.game)) continue;
      const hadWikiErr = wikiErrors.some(err => err.startsWith(`wiki ${u.game} `)) || !LEAK_SOURCES.wiki;
      if (!hadWikiErr) continue;
      let arr = wikiNamesForNanoka.get(u.game);
      if (!arr) { arr = []; wikiNamesForNanoka.set(u.game, arr); }
      arr.push(u.name);
    }
    nanokaRes = await crawlNanoka({
      due,
      now,
      wikiNamesByGame: wikiNamesForNanoka,
      enabled: LEAK_SOURCES.nanoka
    });
    releasedByGame = nanokaRes.releasedByGame || new Map();
    if (nanokaRes.errors.length) for (const err of nanokaRes.errors) log('LỖI  nanoka', err);
    if (nanokaRes.status !== 'skipped') {
      leakSourcesHealth.nanoka = {
        enabled: LEAK_SOURCES.nanoka,
        status: nanokaRes.status,
        lastRun: now.toISOString(),
        count: nanokaRes.upcoming.length,
        note: nanokaRes.errors.join('; ') || nanokaRes.note
      };
    }
    if (nanokaRes.status !== 'skipped') log('OK   nanoka', nanokaRes.note);
  } catch (e) {
    leakSourcesHealth.nanoka = { enabled: LEAK_SOURCES.nanoka, status: 'error', lastRun: now.toISOString(), count: 0, note: e.message };
    log('LỖI  nanoka', e.message);
  }

  state.released = rememberReleased(state.released, { items: seenBanners, released: releasedByGame, now });
  releasedByGame = new Map(Object.entries(state.released));

  // Corroboration pool for official Layer 1a signal (ii): wiki + nanoka + existing non-telegram upcoming
  const corrobForOfficial = new Map();
  const addOfficialCorrob = (g, n) => {
    if (!g || !n) return;
    let arr = corrobForOfficial.get(g);
    if (!arr) { arr = []; corrobForOfficial.set(g, arr); }
    arr.push(n);
  };
  for (const [g, names] of rawWikiNames.entries()) for (const n of names) addOfficialCorrob(g, n);
  for (const u of nanokaRes.upcoming) addOfficialCorrob(u.game, u.name);
  for (const u of (feed.upcoming || [])) {
    if (!due.has(u.game)) continue;
    const srcs = Array.isArray(u.sources) ? u.sources : (u.sourceName ? [u.sourceName] : []);
    if (srcs.length && srcs.every(s => /telegram/i.test(s))) continue;
    addOfficialCorrob(u.game, u.name);
  }

  let officialAiCalls = 0;
  let officialErrors = [...wikiErrors];
  let crawledArticleUrls = new Map();
  try {
    const upRes = await crawlUpcoming({
      due,
      articles,
      items: allBannerItems,
      released: releasedByGame,
      corroborated: corrobForOfficial,
      wikiEnabled: LEAK_SOURCES.wiki,
      wikiResult: wikiRes,
      aiCache,
      aiEnabled: aiAvailable(),
      now
    });
    officialAiCalls = upRes.aiCalls || 0;
    officialErrors = upRes.errors || [];
    crawledArticleUrls = upRes.crawledArticleUrls || new Map();
    for (const err of officialErrors.filter(e => !wikiErrors.includes(e))) log('LỖI  upcoming', err);
    incomingUpcoming.push(...upRes.upcoming);
    // Upgrade news items tagged 'news' to 'character' when recognized via cross-source or Layer 1b AI
    if (upRes.characterArticleIds?.size) {
      for (const n of newsItems) {
        if (n.tag === 'news' && upRes.characterArticleIds.has(n.id)) n.tag = 'character';
      }
    }
    log('OK   upcoming', upRes.note);
  } catch (e) {
    officialErrors = [...wikiErrors, e.message];
    incomingUpcoming.push(...wikiRes.upcoming);
    log('LỖI  upcoming', e.message);
  }

  // Filter wiki/official candidates using nanoka released dates + running/past banners (keeps variants like "X • Y")
  const filteredBase = filterReleasedUpcoming(incomingUpcoming, { items: allBannerItems, released: releasedByGame, now });
  const corroboratedByGame = new Map();
  const addCorrob = (g, n) => {
    if (!g || !n) return;
    let arr = corroboratedByGame.get(g);
    if (!arr) { arr = []; corroboratedByGame.set(g, arr); }
    arr.push(n);
  };
  for (const u of (feed.upcoming || [])) {
    if (!due.has(u.game)) continue;
    const srcs = Array.isArray(u.sources) ? u.sources : (u.sourceName ? [u.sourceName] : []);
    if (srcs.length && srcs.every(s => /telegram/i.test(s))) continue;
    addCorrob(u.game, u.name);
  }
  for (const u of filteredBase) addCorrob(u.game, u.name);
  for (const u of nanokaRes.upcoming) addCorrob(u.game, u.name);

  let tgRes = { upcoming: [], processedByChannel: {}, aiCalls: 0, errors: [], checked: [], status: 'skipped', note: '' };
  try {
    tgRes = await crawlTelegramLeaks({
      due,
      now,
      enabled: LEAK_SOURCES.telegram,
      seenByChannel: state.telegramSeen,
      aiCache,
      corroboratedNamesByGame: corroboratedByGame
    });
    if (tgRes.errors.length) for (const err of tgRes.errors) log('LỖI  telegram', err);
    for (const [ch, ids] of Object.entries(tgRes.processedByChannel || {})) {
      state.telegramSeen[ch] = [...new Set([...(state.telegramSeen[ch] || []), ...ids])].slice(-300);
    }
    if (tgRes.status !== 'skipped') {
      leakSourcesHealth.telegram = {
        enabled: LEAK_SOURCES.telegram,
        status: tgRes.status,
        lastRun: now.toISOString(),
        count: tgRes.upcoming.length,
        aiCalls: tgRes.aiCalls,
        note: tgRes.errors.join('; ') || tgRes.note
      };
      log('OK   telegram', tgRes.note);
    }
  } catch (e) {
    leakSourcesHealth.telegram = { enabled: LEAK_SOURCES.telegram, status: 'error', lastRun: now.toISOString(), count: 0, aiCalls: 0, note: e.message };
    log('LỖI  telegram', e.message);
  }

  const cachePrune = pruneAiCache(aiCache, { now });
  if (tgRes.aiCalls > 0 || officialAiCalls > 0 || cachePrune.removed > 0 || cachePrune.backfilled > 0) {
    await write('ai-cache.json', aiCache);
  }
  if (cachePrune.removed > 0) log('AI dọn cache:', `xoá ${cachePrune.removed} khoá >60 ngày`);

  // alias lookup (wiki page name of the same person) so one character with several names merges into one entry
  state.aliasLookup = state.aliasLookup && typeof state.aliasLookup === 'object' ? state.aliasLookup : {};
  const incomingAll = [...filteredBase, ...nanokaRes.upcoming, ...tgRes.upcoming];
  try {
    const nAlias = await enrichAliases([...(feed.upcoming || []), ...incomingAll], state.aliasLookup, findWikiAlias, { due, now });
    if (nAlias) log('OK   bí danh nhân vật', nAlias);
  } catch (e) { log('LỖI  bí danh', e.message); }
  feed.upcoming = mergeUpcoming(
    stampAnnounced(feed.upcoming || [], articles),
    incomingAll,
    { due, items: allBannerItems, released: releasedByGame, crawledArticles: crawledArticleUrls, now }
  );

  const leakErrs = [...officialErrors, ...nanokaRes.errors, ...tgRes.errors];
  const activeStatuses = Object.values(leakSourcesHealth).map(s => s?.status).filter(s => s && s !== 'off' && s !== 'skipped');
  const leakOverall = activeStatuses.length && activeStatuses.every(s => s === 'error') ? 'error'
    : (leakErrs.length || activeStatuses.some(s => s === 'warn' || s === 'error')) ? 'warn'
    : 'ok';
  health.leaks = {
    status: leakOverall,
    lastRun: now.toISOString(),
    note: leakErrs.join('; '),
    sources: leakSourcesHealth
  };
  log('OK   upcoming tổng', `${feed.upcoming.length} nhân vật`);
}
// character portraits from the wikis for upcoming characters (only for due games)
let portraits = 0;
for (const u of feed.upcoming || []) {
  if (!due.has(u.game)) continue;
  // a final picture (official card, full art, nanoka) is kept; an NPC picture, a card, an article cover or a page's lead picture is looked up again
  if (u.imgSrc && u.portraitV === PORTRAIT_VERSION && isFinalImage(u)) continue;
  u.portraitV = PORTRAIT_VERSION;
  try {
    const f = await findPortrait(u.game, u.name);
    const cand = f ? { imgSrc: f.src, referer: f.referer, wiki: f.page, imgFile: f.file } : null;
    // accepted only when it ranks better; the old local copy and face go with the old picture
    if (cand && betterImage(u, cand) === 'inc') { Object.assign(u, cand); delete u.img; delete u.face; portraits++; log('ảnh', u.name, '→', f.file || 'ảnh chính của trang'); }
    // a kept NPC picture: its wiki link points at the wrong page (Qingping -> Jincui)
    else if (u.imgSrc && imageRank(u) === RANK.NONE) delete u.wiki;
  }
  catch (e) { log('ảnh nhân vật lỗi', u.name, e.message); }
}
// banners: portrait of the featured character (thumbnail), and as art when the notice has none. Cached by name.
if (state.portraitsV !== PORTRAIT_VERSION) { state.portraits = {}; state.portraitsV = PORTRAIT_VERSION; }
const portraitRecs = [];
for (const b of items.filter(i => i.kind === 'banner' && i.bannerType !== 'lightcone')) {
  const name = (b.featured || [])[0] || (/[à-ỹđ]/i.test(b.weapon || '') ? '' : b.weapon);
  if (!name) continue;
  const key = `${b.game}:${name}`;
  try {
    // a missing character picture, an NPC picture or a card is looked up again: the wiki may have the real art by now
    const had = state.portraits[key], npc = x => !!x && imageRank({ imgSrc: x.src, imgFile: x.file }) === RANK.NONE;
    if (!(key in state.portraits) || (!had && b.featured?.length) || npc(had) || /Card/i.test(had?.file || '')) state.portraits[key] = await findPortrait(b.game, name);
    const f = state.portraits[key];
    if (!f || npc(f)) continue;
    const rec = { game: b.game, imgSrc: f.src, referer: f.referer, faceCrop: true };
    portraitRecs.push([b, rec]);
    if ((!b.img && !b.imgSrc) || /nocookie/.test(b.imgSrc || '')) { b.imgSrc = f.src; b.referer = f.referer; }
  } catch (e) { log('ảnh banner lỗi', name, e.message); }
}
if (dueGacha.length) log('ảnh nhân vật tìm thấy', portraits);

// Steam
if (due.has('steam')) {
  try {
    const s = await crawlSteam(prefs, state.steamIds);
    state.steamIds = s.ids;
    if (s.prices.length) offline.prices = s.prices.map(p => ({ ...p, game: 'steam' }));
    const keep = (offline.news || []).filter(n => !String(n.id || '').startsWith('steam-') && (now - new Date(n.date)) < 45 * 864e5);
    offline.news = [...s.news, ...keep].sort((a, b) => new Date(b.date) - new Date(a.date)).slice(0, 20);
    offline.updatedAt = isoVN(now);
    health.steam = { status: s.errors.length ? 'warn' : 'ok', lastRun: now.toISOString(), note: s.errors.join('; ') };
    crawledOk.add('steam');
    log('OK   steam', s.prices.length, 'giá,', s.news.length, 'tin', s.errors.length ? 'lỗi: ' + s.errors.join('; ') : '');
  } catch (e) { health.steam = { status: 'error', lastRun: now.toISOString(), note: e.message }; log('LỖI  steam', e.message); }

  // weekly suggestions (AI proposes, Steam confirms)
  if (aiAvailable() && (!state.suggestAt || now - new Date(state.suggestAt) > 7 * 864e5 || !(offline.suggestions || []).some(x => x.appid))) {
    try { offline.suggestions = await suggestGames(prefs, offline.suggestions || []); state.suggestAt = now.toISOString(); log('gợi ý game:', offline.suggestions.map(x => x.name).join(', ')); }
    catch (e) { log('LỖI  gợi ý game', e.message); }
  }
}

// images: official art and Steam headers, stored once (only fetch/process for due games)
for (const i of items) i.imgW = i.kind === 'patch' || i.kind === 'banner' || i.kind === 'event' ? 1280 : 720;
const dueUpcoming = (feed.upcoming || []).filter(u => due.has(u.game));
for (const u of dueUpcoming) u.imgW = 640;
const dueNews = newsItems.filter(n => due.has(n.game));
for (const n of dueNews) if (n.imgSrc) n.imgW = 640;
const faceRecs = dueUpcoming.filter(u => u.imgSrc).map(u => [u, { game: u.game, imgSrc: u.imgSrc, referer: u.referer, faceCrop: true }]);
const imgTargets = [...items, ...dueUpcoming, ...dueNews, ...(due.has('steam') ? [...(offline.prices || []), ...(offline.suggestions || [])] : []), ...portraitRecs.map(([, r]) => r), ...faceRecs.map(([, r]) => r)];
const imgs = imgTargets.length ? await localizeImages(imgTargets, { ask: aiAvailable() ? askJson : null }) : { fetched: 0, failed: 0 };
for (const [u, r] of faceRecs) u.face = r.img || undefined;
const icons = iconRecs.length ? await localizeImages(iconRecs) : { fetched: 0, failed: 0 };
for (const r of iconRecs) if (r.img) games[r._g] = { ...games[r._g], icon: r.img };
if (dueGacha.length) await write('games.json', stripInternalKeys(games));
for (const [b, r] of portraitRecs) b.portrait = r.img || undefined;
for (const i of items) { delete i.wide; delete i.clean; } // calendar art is not used
for (const r of [...items, ...dueUpcoming, ...dueNews]) delete r.imgW;

// events without a date, or with no end (kept until the rewards are claimed): listed on the game page only
// Petit Planet: events read from the HoYoLAB calendar picture have English names; gameta.gg knows them in Vietnamese
// (its page address is the English name). Names, rewards and the page address are taken over, the dates stay official.
if (floatRes.pp) {
  const key = t => String(t || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
  const bySlug = new Map();
  for (const f of [...floatRes.pp, ...items.filter(i => i.id.startsWith('pp-gm-'))]) { const sl = (String(f.url || '').match(/\/events\/([^/]+)\/?$/) || [])[1]; if (sl) bySlug.set(key(sl), f); }
  const gone = new Set();
  for (const i of items.filter(i => i.game === 'pp' && i.id.includes('-cal-'))) {
    const k = key(i.titleEn || i.title);
    // the page address is the English name; the calendar often adds a sentence after it
    const f = bySlug.get(k) || [...bySlug].find(([sl]) => sl.length >= 10 && k.length >= 10 && (k.startsWith(sl) || sl.startsWith(k)))?.[1]; if (!f) continue;
    i.titleEn = i.titleEn || i.title; i.title = f.title; if (!i.reward && f.reward) { i.reward = f.reward; i.free = true; }
    gone.add(f.id);
  }
  floatRes.pp = floatRes.pp.filter(f => !gone.has(f.id));
  items = items.filter(i => !gone.has(i.id));
}
const allItems = [...keptItems, ...items];
extendSeasonPatch(allItems);
if (dueGacha.length) feed.upcoming = estimateUpcomingDates(feed.upcoming || [], allItems, now);
// Vietnamese titles for events that only have an English name (cached titles apply even without AI)
const activeEvents = allItems.filter(i => i.kind === 'event' && new Date(i.end) > now);
if (activeEvents.length) {
  try {
    const tr = await translateTitles(activeEvents, aiCache, { max: aiAvailable() ? 40 : 0, now });
    applyViTitles(activeEvents, tr.titles);
    health.ai = health.ai || { lastRun: now.toISOString() };
    health.ai.titles = `${Object.keys(tr.titles).length} event có tiêu đề Việt, mới ${tr.done}, lỗi ${tr.failed}, chờ ${tr.waiting}`;
    if (tr.done > 0 || tr.failed > 0 || tr.refreshed > 0) await write('ai-cache.json', aiCache);
    log('AI tiêu đề:', health.ai.titles);
  } catch (e) {
    health.ai = health.ai || { lastRun: now.toISOString() };
    if (Array.isArray(health.ai.failed)) health.ai.failed.push('tiêu đề: ' + e.message);
    log('LỖI  AI tiêu đề', e.message);
  }
}
const removed = await pruneImages([...allItems, ...allItems.map(i => ({ img: i.portrait })), ...(feed.upcoming || []), ...(feed.upcoming || []).map(u => ({ img: u.face })), ...newsItems, ...(offline.prices || []), ...(offline.suggestions || []), ...Object.values(games).map(v => ({ img: v.icon }))]);
log('ảnh: tải', imgs.fetched, 'lỗi', imgs.failed, 'xoá', removed);

feed.floating = [...(feed.floating || []).filter(f => !(f.game in floatRes)), ...Object.values(floatRes).flat()];
feed.items = allItems.sort((a, b) => a.game.localeCompare(b.game) || new Date(a.start) - new Date(b.start));
feed.codes = codes;
if (dueGacha.length || !feed.updatedAt) feed.updatedAt = isoVN(now);
health.updatedAt = now.toISOString();
state.lastRun = now.toISOString();
recordRun(state, crawledOk, now.toISOString(), scheduled);
if (dueGacha.length) state.articles = articles.length;

if (dueGacha.length) {
  await write('feed.json', stripInternalKeys(feed));
  newsData.items = newsItems;
  newsData.updatedAt = isoVN(now);
  await write('news.json', stripInternalKeys(newsData));
}
if (due.has('steam')) await write('offline.json', stripInternalKeys(offline));
await write('health.json', health);
await write('state.json', state);
log(`xong: ${feed.items.length} mục lịch, ${feed.codes.length} code, ${(feed.upcoming || []).length} sắp ra, ${newsItems.length} tin, ${articles.length} bài đã đọc`);

// Petit Planet: gameta.gg events that the HoYoLAB posts already have (same title, or same first and last day)
// are dropped; the official item keeps its hours and gets the reward list when it has none.
function mergeGameta(items) {
  const norm = t => String(t || '').toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '');
  const dayOf = iso => new Date(+new Date(iso) + 8 * 36e5).toISOString().slice(0, 10);
  const near = (a, b) => Math.abs(new Date(dayOf(a)) - new Date(dayOf(b))) <= 864e5;
  const official = items.filter(i => i.kind === 'event' && !i.id.startsWith('pp-gm-'));
  const out = [];
  for (const i of items) {
    if (!i.id.startsWith('pp-gm-')) { out.push(i); continue; }
    const o = official.find(x => norm(x.title) === norm(i.title) || norm(x.titleEn || x.title) === norm(i.title) || (near(x.start, i.start) && near(x.end, i.end)));
    if (o) { if (i.reward && (!o.reward || !/[à-ỹ]/i.test(o.reward))) { o.reward = i.reward; o.free = true; } if (!o._text && i._text) o._text = i._text; continue; }
    out.push(i);
  }
  return out;
}
