// Validates data/*.json before deploy. Exit code 1 on any error.
// Usage: node scripts/check-data.mjs
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { findInternalKeys } from '../crawler/lib/util.mjs';
import { CRAWL_GAMES, ALLOWED_HOURS } from '../crawler/lib/schedule.mjs';
import { NEWS_TAGS } from '../crawler/sources/news.mjs';

const GAMES = ['gi', 'zzz', 'hsr', 'ww', 'idv', 'pp', 'tft'];
const KINDS = ['patch', 'banner', 'event', 'endgame', 'livestream'];
const STATUS = ['official', 'beta', 'leak'];
const SRC = ['official', 'wiki', 'community', 'rule', 'sample'];
const UPCOMING_SRC = ['official', 'wiki', 'community'];
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?([+-]\d{2}:\d{2}|Z)$/;

const errors = [];
const warn = [];
const read = p => { try { return JSON.parse(readFileSync(new URL('../' + p, import.meta.url))); } catch (e) { errors.push(`${p}: không đọc được JSON (${e.message})`); return null; } };
const date = (where, v) => { if (typeof v !== 'string' || !ISO.test(v) || isNaN(new Date(v))) { errors.push(`${where}: ngày không hợp lệ "${v}"`); return null; } return new Date(v); };

const feed = read('data/feed.json');
if (feed) {
  date('feed.updatedAt', feed.updatedAt);
  const ids = new Set();
  for (const i of feed.items || []) {
    const w = `item ${i.id}`;
    if (!i.id) errors.push('item thiếu id');
    if (ids.has(i.id)) errors.push(`${w}: trùng id`);
    ids.add(i.id);
    if (!GAMES.includes(i.game)) errors.push(`${w}: game "${i.game}" không hợp lệ`);
    if (!KINDS.includes(i.kind)) errors.push(`${w}: kind "${i.kind}" không hợp lệ`);
    if (i.src && !SRC.includes(i.src)) errors.push(`${w}: src "${i.src}" không hợp lệ`);
    if (!i.title) errors.push(`${w}: thiếu title`);
    const s = date(`${w}.start`, i.start), e = date(`${w}.end`, i.end);
    if (s && e && !(s < e)) errors.push(`${w}: start phải trước end`);
    if (i.kind === 'banner' && i.bannerType !== 'weapon' && i.bannerType !== 'lightcone' && !(i.featured || []).length) warn.push(`${w}: banner chưa có featured`);
    if (i.kind === 'event' && !i.reward) warn.push(`${w}: event chưa có reward`);
    // a recurring endgame mode has a cycle in days; one opened per version (Stygian Onslaught) has none
    if (i.kind === 'endgame' && i.every != null && !(i.every > 0)) errors.push(`${w}: every phải là số ngày dương`);
  }
  for (const f of feed.floating || []) {
    if (!f.id || !f.title || !GAMES.includes(f.game)) errors.push(`floating ${f.title}: thiếu id, title hoặc game`);
    if (ids.has(f.id)) errors.push(`floating ${f.id}: trùng id với một item`);
  }
  for (const c of feed.codes || []) {
    if (!GAMES.includes(c.game) || !c.code) errors.push(`code ${c.code}: thiếu game hoặc code`);
    if (c.expires != null) date(`code ${c.code}.expires`, c.expires);
  }
  const upIds = new Set();
  for (const u of feed.upcoming || []) {
    const w = `upcoming ${u?.name || u?.id || '?'}`;
    if (!u || typeof u !== 'object' || Array.isArray(u)) { errors.push('upcoming item không hợp lệ'); continue; }
    if (!u.id || typeof u.id !== 'string' || !u.name || typeof u.name !== 'string' || !GAMES.includes(u.game)) errors.push(`${w}: thiếu id, name hoặc game`);
    else if (upIds.has(u.id)) errors.push(`${w}: trùng id "${u.id}"`);
    else upIds.add(u.id);
    if (!STATUS.includes(u.status)) errors.push(`${w}: status "${u.status}" không hợp lệ`);
    if (u.src !== undefined && !UPCOMING_SRC.includes(u.src)) errors.push(`${w}: src "${u.src}" không hợp lệ`);
    if (u.status !== 'official' && u.src === 'official') errors.push(`${w}: leak/beta không được ghi src official`);
    if (u.date != null) date(`${w}.date`, u.date);
    if (u.firstSeen != null) date(`${w}.firstSeen`, u.firstSeen);
    if (u.updatedAt != null) date(`${w}.updatedAt`, u.updatedAt);
    if (u.url != null && u.url !== '' && (typeof u.url !== 'string' || !/^https?:\/\/\S+$/i.test(u.url))) errors.push(`${w}: url không hợp lệ "${u.url}"`);
    if (u.imgSrc != null && u.imgSrc !== '' && (typeof u.imgSrc !== 'string' || !/^https?:\/\/\S+$/i.test(u.imgSrc))) errors.push(`${w}: imgSrc không hợp lệ "${u.imgSrc}"`);
    if (u.rarity !== undefined && u.rarity !== null && typeof u.rarity !== 'string' && typeof u.rarity !== 'number') errors.push(`${w}: rarity không hợp lệ`);
    if (u.confirmedPlayable !== undefined && typeof u.confirmedPlayable !== 'boolean') errors.push(`${w}: confirmedPlayable phải là boolean`);
    for (const k of ['sourceName', 'version', 'element', 'path', 'weapon', 'img']) {
      if (u[k] !== undefined && u[k] !== null && typeof u[k] !== 'string') errors.push(`${w}: ${k} phải là chuỗi`);
    }
    if (u.aliases !== undefined && (!Array.isArray(u.aliases) || u.aliases.some(x => typeof x !== 'string' || !x.trim()))) errors.push(`${w}: aliases phải là mảng chuỗi không rỗng`);
    if (u.ids !== undefined && (!Array.isArray(u.ids) || u.ids.some(x => typeof x !== 'string' || !x))) errors.push(`${w}: ids phải là mảng chuỗi`);
    if (u.npcBefore !== undefined && typeof u.npcBefore !== 'boolean') errors.push(`${w}: npcBefore phải là boolean`);
    if (u.sources !== undefined) {
      if (!Array.isArray(u.sources) || u.sources.some(s => typeof s !== 'string' || !s.trim())) {
        errors.push(`${w}: sources phải là mảng chuỗi không rỗng`);
      }
    }
  }
  for (const p of findInternalKeys(feed, 'feed')) errors.push(`${p}: khoá nội bộ bắt đầu bằng "_" không được xuất ra`);
}
const offline = read('data/offline.json');
if (offline) {
  for (const p of findInternalKeys(offline, 'offline')) errors.push(`${p}: khoá nội bộ bắt đầu bằng "_" không được xuất ra`);
}
let news = null;
const newsUrl = new URL('../data/news.json', import.meta.url);
if (existsSync(newsUrl)) {
  news = read('data/news.json');
  if (news !== null) {
    if (typeof news !== 'object' || Array.isArray(news)) {
      errors.push('data/news.json: phải là JSON object');
    } else {
      if (news.updatedAt != null) date('news.updatedAt', news.updatedAt);
      if (!Array.isArray(news.items)) {
        errors.push('news.items: phải là mảng');
      } else {
        const newsIds = new Set();
        for (const n of news.items) {
          const w = `news ${n?.id || '?'}`;
          if (!n || typeof n !== 'object' || Array.isArray(n)) { errors.push('news item không hợp lệ'); continue; }
          if (!n.id || typeof n.id !== 'string') errors.push('news item thiếu id');
          else if (newsIds.has(n.id)) errors.push(`${w}: trùng id`);
          else newsIds.add(n.id);
          if (!GAMES.includes(n.game)) errors.push(`${w}: game "${n.game}" không hợp lệ`);
          if (!NEWS_TAGS.includes(n.tag)) errors.push(`${w}: tag "${n.tag}" không hợp lệ`);
          if (!n.title || typeof n.title !== 'string') errors.push(`${w}: thiếu title`);
          if (typeof n.url !== 'string' || !/^https?:\/\/\S+$/i.test(n.url)) errors.push(`${w}: url không hợp lệ "${n.url}"`);
          date(`${w}.date`, n.date);
          if (n.summary !== undefined && typeof n.summary !== 'string') errors.push(`${w}: summary phải là chuỗi`);
          if (n.imgSrc && (typeof n.imgSrc !== 'string' || !/^https?:\/\/\S+$/i.test(n.imgSrc))) errors.push(`${w}: imgSrc không hợp lệ "${n.imgSrc}"`);
        }
      }
      for (const p of findInternalKeys(news, 'news')) errors.push(`${p}: khoá nội bộ bắt đầu bằng "_" không được xuất ra`);
    }
  }
}
const prefs = read('data/prefs.json');
if (prefs && prefs.crawl !== undefined) {
  if (!prefs.crawl || typeof prefs.crawl !== 'object' || Array.isArray(prefs.crawl)) {
    errors.push('prefs.crawl: phải là JSON object');
  } else {
    for (const [g, cfg] of Object.entries(prefs.crawl)) {
      if (!CRAWL_GAMES.includes(g)) { errors.push(`prefs.crawl.${g}: game không hợp lệ`); continue; }
      if (!cfg || typeof cfg !== 'object' || Array.isArray(cfg)) { errors.push(`prefs.crawl.${g}: phải là object`); continue; }
      if (cfg.enabled !== undefined && typeof cfg.enabled !== 'boolean') errors.push(`prefs.crawl.${g}.enabled: phải là boolean`);
      if (cfg.everyHours !== undefined && !ALLOWED_HOURS.includes(cfg.everyHours)) errors.push(`prefs.crawl.${g}.everyHours: phải thuộc [${ALLOWED_HOURS.join(', ')}]`);
    }
  }
}
read('data/health.json');
read('data/rules/income.json');
read('data/rules/daily.json');
if (existsSync(new URL('../data/games.json', import.meta.url))) {
  const games = read('data/games.json');
  if (games) {
    for (const p of findInternalKeys(games, 'games')) errors.push(`${p}: khoá nội bộ bắt đầu bằng "_" không được xuất ra`);
  }
}

const redeemedUrl = new URL('../data/redeemed.json', import.meta.url);
if (existsSync(redeemedUrl)) {
  const rawRedeemed = readFileSync(redeemedUrl, 'utf8');
  if (/(ltoken|stoken|cookie_token|ltuid|account_id|"uid")/i.test(rawRedeemed)) {
    errors.push('data/redeemed.json: phát hiện từ khóa nhạy cảm (cookie/uid)');
  }
  const redeemed = read('data/redeemed.json');
  if (redeemed !== null) {
    if (typeof redeemed !== 'object' || Array.isArray(redeemed)) {
      errors.push('data/redeemed.json: phải là JSON object');
    } else {
      if (redeemed.updatedAt != null) date('redeemed.updatedAt', redeemed.updatedAt);
      if (!['unconfigured', 'ok', 'expired', 'error'].includes(redeemed.cookieStatus)) {
        errors.push(`redeemed.cookieStatus "${redeemed.cookieStatus}" không hợp lệ`);
      }
      for (const [k, c] of Object.entries(redeemed.codes || {})) {
        if (!c || typeof c !== 'object') { errors.push(`redeemed.codes[${k}]: không hợp lệ`); continue; }
        if (!GAMES.includes(c.game) || !c.code) errors.push(`redeemed.codes[${k}]: thiếu game hoặc code`);
        date(`redeemed.codes[${k}].at`, c.at);
      }
      if (redeemed.discoveredCodes !== undefined) {
        if (!Array.isArray(redeemed.discoveredCodes)) {
          errors.push('redeemed.discoveredCodes: phải là mảng');
        } else {
          for (const c of redeemed.discoveredCodes) {
            if (!c || typeof c !== 'object' || !GAMES.includes(c.game) || !c.code) {
              errors.push(`redeemed.discoveredCodes ${c?.code}: thiếu game hoặc code`);
              continue;
            }
            if (c.expires != null) date(`redeemed.discoveredCodes ${c.code}.expires`, c.expires);
            if (c.addedAt != null) date(`redeemed.discoveredCodes ${c.code}.addedAt`, c.addedAt);
          }
        }
      }
      for (const p of findInternalKeys(redeemed, 'redeemed')) errors.push(`${p}: khoá nội bộ bắt đầu bằng "_" không được xuất ra`);
    }
  }
}

// data/ is published on the public site: no login cookie or token may ever be in it
const SECRET_RE = /\b(stoken(_v2)?|ltoken(_v2)?|cookie_token(_v2)?|login_ticket|account_mid_v2|ltmid_v2)\s*["=:]/i;
for (const f of readdirSync(new URL('../data/', import.meta.url)).filter(f => f.endsWith('.json'))) {
  const raw = readFileSync(new URL('../data/' + f, import.meta.url), 'utf8');
  if (SECRET_RE.test(raw)) errors.push(`data/${f}: có dấu hiệu cookie/token đăng nhập, không được đăng công khai`);
}
for (const m of warn) console.log('cảnh báo:', m);
for (const m of errors) console.error('lỗi:', m);
console.log(errors.length ? `${errors.length} lỗi` : `Dữ liệu hợp lệ (${feed?.items?.length ?? 0} item, ${feed?.codes?.length ?? 0} code, ${feed?.upcoming?.length ?? 0} nhân vật sắp ra, ${news?.items?.length ?? 0} tin)`);
process.exit(errors.length ? 1 : 0);
