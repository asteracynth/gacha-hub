// In-game announcement API (Genshin, ZZZ, Honkai: Star Rail). Gives version, banner and event announcements with
// banner art. The list's start_time is when the notice appears, not when the event opens, so the
// real start comes from the "Duration" text in the content. Times are server time (UTC+8).
import { http, htmlToText, parseServer, findRange, isoVN, uniq, picturesWithText } from '../lib/util.mjs';
import { CURRENCY_NAMES, PAID_CURRENCY_NAMES, CURRENCY_NAMES_VI, TICKET_NAMES, REWARD_AMOUNT_RE, PULL_CURRENCY_RE, singularCurrency } from '../lib/currencies.mjs';
import { statedReward, PAID_SENTENCE_RE } from './event-rewards.mjs';

const API = {
  gi: { base: 'https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/', q: 'game=hk4e&game_biz=hk4e_global&lang=en&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000', maint: 5 },
  zzz: { base: 'https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/', q: 'game=nap&game_biz=nap_global&lang=en&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000', maint: 5 },
  hsr: { base: 'https://sg-hkrpg-api.hoyoverse.com/common/hkrpg_global/announcement/api/', q: 'game=hkrpg&game_biz=hkrpg_global&lang=en&bundle_id=hkrpg_global&platform=pc&region=prod_official_asia&level=70&uid=800000000', maint: 5 }
};
const NEWS_FALLBACK_URL = {
  gi: 'https://genshin.hoyoverse.com/en/news',
  zzz: 'https://zenless.hoyoverse.com/en-us/news',
  hsr: 'https://hsr.hoyoverse.com/en-us/news'
};
const PATCH_DAYS = 42;
const SKIP = /new stages?\b|mission description|collaboration warp details|project astro-warp|survey|phishing|fair use|community|top-up center|known issues|compensation|gameplay rules|what's new|new content overview|social media|faq|renaming|notice|daily check-in|new stock|store|city fund|recommended devices|resolution regarding/i;
const ELEM = 'Pyro|Hydro|Anemo|Electro|Dendro|Cryo|Geo';
const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pluralAlt = list => list.map(n => (/s$/i.test(n) ? `${escRe(n)}(?:es)?` : `${escRe(n)}s?`)).join('|');
const SPEND_CUR_ALT = pluralAlt([...CURRENCY_NAMES, ...PAID_CURRENCY_NAMES]);
const SPEND_CUR_VI_ALT = CURRENCY_NAMES_VI.map(escRe).join('|');
// Boopon only pulls on the free Bangboo channel: spending it does not make an event paid
const SPEND_TICKET_ALT = pluralAlt(TICKET_NAMES.filter(n => n !== 'Boopon'));

const COST_BEFORE_RE = /\b(?:spend|consume|cost|costs|pay|exchange|use|using|requires?|requiring|refund|refunded|worth|price(?:\s+of)?|priced\s+at)\s+(?:up to\s+|a total of\s+|at least\s+)?$/i;
const COST_AFTER_RE = /^\s*(?:(?:can be\s+|may be\s+|is\s+|are\s+|will be\s+)?(?:(?:exchanged|used|spent|consumed|required|needed)\s+(?:for|to\s+(?:exchange|obtain|get|draw|pull|buy|purchase|redeem))|refunded)\b|per\s+(?:draw|pull|attempt|spin|ticket|pass|invitation)\b|each\b)/i;

// "receive an extra 30 Stellar Jades": the amount before the name counts only right after a "you get it" verb
const AMOUNT_FIRST_RE = new RegExp(String.raw`\b(?:obtain|receive|claim|get|earn)\s+(?:an?\s+)?(?:(?:extra|additional|bonus|total of|up to)\s+)*(\d+(?:,\d{3})*)\s+(${pluralAlt([...CURRENCY_NAMES, ...TICKET_NAMES])})\b`, 'gi');

export function rewardOf(text) {
  const s = String(text || '');
  const hits = [];
  for (const m of s.matchAll(REWARD_AMOUNT_RE)) {
    const start = m.index, end = start + m[0].length;
    const before = s.slice(Math.max(0, start - 60), start).split(/[\n.!?]/).pop();
    const after = s.slice(end, Math.min(s.length, end + 60)).split(/[\n.!?]/)[0];
    if (COST_BEFORE_RE.test(before) || COST_AFTER_RE.test(after)) continue;
    hits.push(`${singularCurrency(m[1])} ×${m[2].replace(/,/g, '')}`);
  }
  for (const m of s.matchAll(AMOUNT_FIRST_RE)) {
    const before = s.slice(Math.max(0, m.index - 100), m.index).split(/[\n.!?]/).pop();
    const after = s.slice(m.index + m[0].length).slice(0, 60).split(/[\n.!?]/)[0];
    if (PAID_SENTENCE_RE.test(before) || PAID_SENTENCE_RE.test(after) || COST_AFTER_RE.test(after)) continue;
    hits.push(`${singularCurrency(m[2])} ×${m[1].replace(/,/g, '')}`);
  }
  return uniq(hits).slice(0, 3).join(', ');
}

const PAID_TITLE_RE = /\b(purchase|bundles?|top-?ups?|supply packs?|gift packs?|gift box(?:es)?|battle pass|nameless honor|nameless glory|nameless medal|gnostic hymn|gnostic chorus|pioneer podcast|city fund|huân chương khách vô danh|bài ca trân châu|outfit sale|spending event|(?:fashion|outfit|costume)\s+(?:draw|gacha|pull|raffle))\b|rút thời trang|rút trang phục|túi hỗ trợ|gói quà|nạp tích lũy|tích lũy nạp|mở bán hạn giờ|vinh dự vô danh|nhật ký hành trình/i;
const PAID_TEXT_RE = new RegExp([
  // "first draw/pull is free" or "subsequent draws consume/cost..."
  String.raw`\bfirst\s+(?:draw|pull|attempt|spin|try)\s+(?:is|will be)\s+free\b`,
  String.raw`\b(?:subsequent|following|additional)\s+(?:draws?|pulls?|attempts?|spins?)\s+(?:will\s+)?(?:consume|cost|require)\b`,
  String.raw`lần\s+(?:rút|quay)\s+đầu(?:\s+tiên)?\s+(?:sẽ\s+)?miễn phí`,
  String.raw`các\s+lần\s+(?:rút|quay)\s+sau\s+(?:cần\s+)?tiêu hao`,
  // spending or exchanging pull/paid currency for draw items (tickets, passes, invitations) or pulls
  String.raw`\b(?:\d+(?:,\d{3})*\s+)?(?:${SPEND_CUR_ALT})(?:\s*[×x*]\s*\d+(?:,\d{3})*)?\s+(?:can be\s+|may be\s+)?(?:(?:exchanged|spent|consumed)\s+(?:for|to\s+(?:exchange|obtain|get|purchase|buy|draw|pull))|used\s+(?:for\s+(?:draws?|pulls?|tickets?|pass(?:es)?|invitations?)|to\s+(?:draw|pull|purchase|buy|exchange)))`,
  String.raw`\b(?:exchange|spend|consume|cost|costs|pay)\s+(?:\d+(?:,\d{3})*\s+)?(?:${SPEND_CUR_ALT})(?:\s*[×x*]\s*\d+(?:,\d{3})*)?\s+(?:for|per\s+(?:draw|pull|attempt|spin)|to\s+(?:draw|pull|spin|obtain|buy|purchase|exchange))`,
  String.raw`(?:${SPEND_CUR_VI_ALT})\s*[×x*]\s*\d+(?:[.,]\d{3})*\s+(?:có thể\s+)?đổi\b`,
  // consuming pull tickets or purchasing draw tickets/passes/invitations
  String.raw`\b(?:consume|spend|use)\s+(?:\d+(?:,\d{3})*\s+)?(?:${SPEND_TICKET_ALT})\s+(?:to\s+(?:draw|pull|participate|enter)|per\s+(?:draw|pull))\b`,
  String.raw`\b(?:purchase|buy)\s+(?:[\w-]+\s+){0,3}(?:tickets?|pass(?:es)?|invitations?|vouchers?)\b`,
  // escalating draw cost or max ticket/invitation consumption in gacha-draw rules
  String.raw`\b(?:number|amount|quantity|cost)\s+of\s+["“]?[\w\s-]{0,30}\b(?:tickets?|pass(?:es)?|invitations?|vouchers?)["”]?\s+(?:consumed|required|needed|spent)\s+(?:will\s+)?increase`,
  String.raw`\b(?:consume|spend)\s+(?:up to|at most|a maximum of)\s+["“]?[\w\s-]{0,30}\b(?:tickets?|pass(?:es)?|invitations?|vouchers?)["”]?\s*[×x*]?\s*\d+`,
  String.raw`tiêu hao\s+(?:tối đa\s+)?["“]?[^"”\n]{1,35}(?:Thư Mời|Vé|Phiếu)[^"”\n]{0,15}["”]?\s*[×x*]\s*\d+`,
  String.raw`số lượng\s+(?:["“][^"”\n]{1,35}["”]\s+)?(?:cần\s+)?tiêu hao\s+(?:sẽ\s+)?tăng dần`,
  // direct shop purchase or paid battle pass unlock
  String.raw`\b(?:available for purchase|purchase limit|limited-time (?:sale|discount)|discounted price|unlock\s+["“]?(?:Nameless Glory|Nameless Medal|Gnostic Hymn|Gnostic Chorus|New Eridu City Fund))\b`,
  String.raw`giới hạn mua\s+\d+\s+lần|giá sau giảm|mở khóa\s+["“]?(?:Vinh Quang Khách Vô Danh|Huân Chương Khách Vô Danh|Nhật Ký Hành Trình Trân Châu|Bài Ca Trân Châu)`
].join('|'), 'i');

export function isPaidEvent(title, text = '', viTitle = '', viText = '') {
  return PAID_TITLE_RE.test(`${title || ''}\n${viTitle || ''}`) || PAID_TEXT_RE.test(`${text || ''}\n${viText || ''}`);
}
const clean = s => htmlToText(s).replace(/\s+/g, ' ').trim();
// 'Sự Kiện "Khung Hình Uy Thế": Khiêu Chiến Chụp Ảnh' -> 'Khung Hình Uy Thế'; 'Thất Thánh Triệu Hồi - Chế Độ Nhiệt Huyết: Kế Sách' -> part before ':'
function shortTitleVi(t) {
  const q = t.match(/Sự Kiện(?: Web)? ["“]([^"”]+)["”]/i) || t.match(/^Giới Thiệu (?:Sự Kiện )?["“]([^"”]+)["”]/i) || t.match(/^["“]([^"”]+)["”]/);
  if (q) return q[1];
  // one quoted name in the title ('Chi Tiết Sự Kiện Rút Thời Trang "Mỹ Học Vũ Trụ"') is the event's name
  const one = [...t.matchAll(/["“]([^"”]{5,})["”]/g)];
  if (one.length === 1 && !/^Cập Nhật/i.test(one[0][1])) return one[0][1];
  const segs = t.replace(/^Sự kiện\s+/i, '').split(/:\s|,\s/).map(x => x.replace(/[!.]+$/, '').trim()).filter(Boolean);
  const vi = x => /[à-ỹđ]/i.test(x);
  // 'Encounter: Interlude…: Cập Nhật Thiên Âm Nhã Tập' -> the Vietnamese part
  if (!vi(segs[0]) && segs.some(vi)) return segs.filter(vi).pop().replace(/^Cập Nhật\s+/i, '');
  return segs[0] || t;
}
// '"Frames of Fierce Splendor" Event: Photography Challenge' -> 'Frames of Fierce Splendor'
function shortTitle(t) {
  const q = t.match(/^[“"]([^”"]+)[”"]/) || t.match(/^The [“"]([^”"]+)[”"]/) || t.match(/^Participate in [“"]([^”"]+)[”"]/i) || t.match(/^Take Part in [“"]([^”"]+)[”"]/i);
  if (q) return q[1];
  return t.replace(/\s*Event Details$/i, '').replace(/\s+(Event)?\s*[:–-].*$/, '').replace(/ Is Now Live.*$/i, '').trim() || t;
}

function featuredGI(text, title) {
  const five = [...text.matchAll(new RegExp(`5-star (?:character|characters)[^"]*?"[^"]+" ([A-Z][\\w' .:-]+?) \\((?:${ELEM})\\)`, 'g'))].map(m => m[1].trim());
  const chron = (text.match(/5-Star Characters:\s*([^\n|]+)/) || [])[1];
  const fourLine = (text.match(/4-star characters?([^\n]+)/i) || [])[1] || '';
  const four = [...fourLine.matchAll(new RegExp(`"[^"]+" ([A-Z][\\w' .:-]+?) \\((?:${ELEM})\\)`, 'g'))].map(m => m[1].trim());
  const weapons = [...title.matchAll(/(?:for |and )([A-Z][\w' -]+?) \((?:Sword|Claymore|Polearm|Bow|Catalyst)\)/g)].map(m => m[1].trim());
  return { featured: uniq(chron ? chron.split('/').map(s => s.trim()) : five), fourStar: uniq(four), weapon: weapons.join(' & ') };
}
function featuredZZZ(text) {
  const s = [...text.matchAll(/S-Rank (?:Agent|W-Engine|Bangboo) "?([A-Z][\w' .:-]+?)"?(?: \(|,| will| is|\n)/g)].map(m => m[1].trim());
  const a = [...text.matchAll(/A-Rank Agents? ([A-Z][\w' .:-]+?)(?: \(|,| and)/g)].map(m => m[1].trim());
  return { featured: uniq(s), fourStar: uniq(a), weapon: '' };
}

// a web event notice carries the event page (act.hoyoverse.com …); tracking parameters are dropped
function webLink(html) {
  const u = (String(html || '').replace(/&amp;/g, '&').match(/https:\/\/(?:act|webstatic)\.hoyoverse\.com\/[^\s"'<>)]+/) || [])[0];
  if (!u) return '';
  try { const x = new URL(u); for (const k of [...x.searchParams.keys()]) if (/^utm_|^hyl_/.test(k)) x.searchParams.delete(k); return x.toString(); } catch { return ''; }
}

const noticeText = t => { t = String(t || '').replace(/\n{3,}/g, '\n\n').trim(); return t.length > 6000 ? t.slice(0, 6000).replace(/\s+\S*$/, '') + ' …' : t; };

// getAnnList sometimes answers in European or American server time while still saying timezone 8 (seen 2026-12:
// the end of Genshin 7.3 moved 13 hours back in some crawls). The text of each notice is always in Asia time, so the notices
// whose text has an end date show the difference: the hours to add back, when at least 2 agree and outnumber the exact ones.
export function listShift(anns, textOf, tz = 8) {
  const votes = new Map();
  for (const a of anns) {
    const listed = parseServer(a.end_time, tz), real = findRange(textOf(a.ann_id) || '')?.end;
    if (!listed || !real) continue;
    const h = (real - listed) / 36e5, r = Math.round(h);
    if (Math.abs(h - r) > 0.05 || (r !== 0 && (r < 5 || r > 15))) continue; // Europe 6-7 h, America 12-13 h behind
    votes.set(r, (votes.get(r) || 0) + 1);
  }
  const [best, n] = [...votes].sort((x, y) => y[1] - x[1])[0] || [0, 0];
  return best && n >= 2 && n > (votes.get(0) || 0) ? best : 0;
}

export async function crawlAnn(game) {
  const cfg = API[game];
  const [list, content] = await Promise.all([http(`${cfg.base}getAnnList?${cfg.q}`), http(`${cfg.base}getAnnContent?${cfg.q}`)]);
  // official Vietnamese text, same ann_id as English. Structure is parsed from English, names shown in Vietnamese.
  const qvi = cfg.q.replace('lang=en', 'lang=vi');
  const [viList, viContent] = await Promise.all([http(`${cfg.base}getAnnList?${qvi}`).catch(() => null), http(`${cfg.base}getAnnContent?${qvi}`).catch(() => null)]);
  const VI = {};
  for (const a of [...(viList?.data?.list || []).flatMap(g => g.list || []), ...(viList?.data?.pic_list || []).flatMap(p => (p.type_list || []).flatMap(t => t.list || []))]) VI[a.ann_id] = { title: clean(a.title), banner: a.banner || '' };
  for (const c of [...(viContent?.data?.list || []), ...(viContent?.data?.pic_list || [])]) VI[c.ann_id] = { ...(VI[c.ann_id] || {}), html: c.content || '', text: htmlToText(c.content), banner: VI[c.ann_id]?.banner || c.banner || '' };
  const viTitle = id => VI[id]?.title || '';
  // Vietnamese art first (text on the banner is in Vietnamese), English art otherwise
  const art = a => VI[a.ann_id]?.banner || a.banner || body[a.ann_id]?.banner || '';
  if (list.retcode !== 0 || content.retcode !== 0) throw new Error(`retcode ${list.retcode}/${content.retcode}`);
  const body = Object.fromEntries([...(content.data?.list || []), ...(content.data?.pic_list || [])].map(c => [c.ann_id, c]));
  const anns0 = [
    ...(list.data?.list || []).flatMap(g => (g.list || []).map(a => ({ ...a, group: g.type_label }))),
    ...(list.data?.pic_list || []).flatMap(p => (p.type_list || []).flatMap(t => (t.list || []).map(a => ({ ...a, group: 'pic' }))))
  ];
  // a notice can be listed under two groups: read it once
  const anns = anns0.filter((a, k) => anns0.findIndex(b => b.ann_id === a.ann_id) === k);
  const tz = Number.isFinite(+list.data?.timezone) ? +list.data.timezone : 8;
  // hours to add when this answer was written in another region's time (see listShift)
  const shift = listShift(anns, id => htmlToText(body[id]?.content), tz);
  const listTime = v => { const d = parseServer(v, tz); return d && shift ? new Date(+d + shift * 36e5) : d; };
  const now = Date.now(), items = [], articles = [];
  let patch = null;

  // version first: every "after the update" start depends on it
  for (const a of anns) {
    const title = clean(a.title), text = htmlToText(body[a.ann_id]?.content);
    const v = title.match(/"([^"]+)" Version (\d+\.\d+) Update Details/i) || title.match(/Version (\d+\.\d+)(?: "([^"]+)")? Update (?:Details|Announcement)/i);
    if (!v) continue;
    const ver = /^\d/.test(v[1]) ? v[1] : v[2], name = /^\d/.test(v[1]) ? v[2] : v[1];
    const startTxt = text.match(/(?:Update Start Time\]?|Begins at)\s*\n?\s*(\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2})/), endTxt = text.match(/(?:ending on|will run from[^\n]*? until) (\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2})/);
    let end = endTxt ? parseServer(endTxt[1]) : listTime(a.end_time);
    const start = startTxt ? parseServer(startTxt[1]) : new Date(+end - PATCH_DAYS * 864e5);
    if (startTxt && !endTxt) end = new Date(+start + PATCH_DAYS * 864e5);
    patch = { ver, start, end, noticeVi: VI[a.ann_id]?.text || '' };
    const viName = (viTitle(a.ann_id).match(/["“]([^"”]+)["”]/) || [])[1];
    items.push({ id: `${game}-v${ver}`, game, kind: 'patch', title: `Phiên bản ${ver}${viName || name ? ` "${viName || name}"` : ''}`, titleEn: name || undefined, start: isoVN(start), end: isoVN(end), src: 'official', img: art(a), version: ver, notice: noticeText(VI[a.ann_id]?.text || text) });
  }
  // ZZZ: one notice lists every Signal Search channel of the version with a shared period
  const zzzChannels = (a, text, title) => {
    const r = findRange(text);
    const end = r?.end || listTime(a.end_time), start = r?.start || afterUpdate(r?.afterVersion) || listTime(a.start_time);
    if (!start || !end || !(start < end)) return [];
    const out = [], parts = text.split(/"([^"]+)" Signal Search Details/);
    // Vietnamese channel names appear in the same order in the Vietnamese notice
    const viNames = [...(VI[a.ann_id]?.text || '').matchAll(/Sự Kiện Chỉnh Kênh ["“]([^"”]+)["”]/gi)].map(m => m[1]);
    // each channel's banner picture sits right above its section (Vietnamese notice first: its pictures carry Vietnamese text)
    const viPics = picturesWithText(VI[a.ann_id]?.html), enPics = picturesWithText(body[a.ann_id]?.content);
    // a channel's picture sits under its header, above the line naming its S-Rank (the next header follows)
    const head = p => p.after.split(/Sự Kiện Chỉnh Kênh|Signal Search Details/i)[0];
    const picOf = (featured, vi, idx, total) => viPics.find(p => head(p).includes(featured) || (vi && head(p).includes(vi)))?.src || enPics.find(p => head(p).includes(featured))?.src
      || (viPics.length === total ? viPics[idx].src : enPics.length === total ? enPics[idx].src : '');
    for (let k = 1; k < parts.length; k += 2) {
      const name = parts[k], body = parts[k + 1] || '';
      const m = body.match(/S-Rank (Agent|W-Engine) ([A-Z][\w' .:-]+?) \(/);
      if (!m) continue;
      const agent = m[1] === 'Agent';
      const total = (parts.length - 1) / 2, vn = viNames.length === total ? viNames[(k - 1) / 2] : '';
      out.push({ id: `zzz-ann-${a.ann_id}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, game: 'zzz', kind: 'banner', bannerType: agent ? 'character' : 'weapon', title: vn || name, titleEn: name, featured: agent ? [m[2].trim()] : [], weapon: agent ? undefined : m[2].trim(), start: isoVN(start), end: isoVN(end), src: 'official', img: picOf(m[2].trim(), vn, (k - 1) / 2, total) || '', notice: noticeText(VI[a.ann_id]?.text || text) });
    }
    return out;
  };
  const afterUpdate = ver => patch && (!ver || ver === patch.ver) ? new Date(+patch.start + cfg.maint * 36e5) : null;

  for (const a of anns) {
    const html = body[a.ann_id]?.content || '', text = htmlToText(html);
    const title = clean(a.title) || clean(a.subtitle) || clean(body[a.ann_id]?.title) || (text.split('\n')[0] || '').slice(0, 120);
    if (!title) continue;
    if (game === 'zzz' && /Limited-Time Channels/i.test(title)) { items.push(...zzzChannels(a, text, title)); continue; }
    const web = webLink(VI[a.ann_id]?.html || html) || webLink(html);
    // getAnnList has no separate publish_time on most endpoints; start_time is when the notice starts displaying in-game
    const annDate = listTime(a.publish_time || a.create_time || a.start_time);
    articles.push({ id: `${game}-ann-${a.ann_id}`, game, title, viTitle: viTitle(a.ann_id), text, vi: VI[a.ann_id]?.text || '', img: art(a), url: web || NEWS_FALLBACK_URL[game] || '', date: annDate ? annDate.toISOString() : '', source: 'Thông báo game' });
    if (/Update (Details|Announcement)/i.test(title) || SKIP.test(title)) continue;
    if (a.group === 'Miliastra Wonderland' || /permanently (?:join|available)|Limited-Time Channels|Outstanding Partner|Creator Contest|Submission/i.test(title + ' ' + text.slice(0, 400))) continue;
    const listEnd = listTime(a.end_time);
    if (!listEnd || listEnd < now - 2 * 864e5 || listEnd - now > 150 * 864e5) continue; // gone, or permanent/new-player content
    const r = findRange(text);
    let start = r?.start || (r?.afterVersion ? afterUpdate(r.afterVersion) : null);
    const end = r?.end && Math.abs(r.end - listEnd) < 3 * 864e5 ? r.end : listEnd;
    let approx = false;
    if (!start) { start = /throughout the entirety|after the version/i.test(text) ? afterUpdate() : listTime(a.start_time); approx = true; }
    if (!start || !(start < end)) continue;
    if (game === 'hsr' && /Event Warp|Collaboration Warp/i.test(title)) {
      items.push(...warpsHSR(text, VI[a.ann_id]?.text || '', { id: `${game}-ann-${a.ann_id}`, afterUpdate, art: art(a), ver: (title.match(/Version (\d+\.\d+)/) || [])[1], phase: (title.match(/Phase (I{1,2})\b/) || [])[1] }));
      continue;
    }
    const isWish = game === 'gi' ? /^Event Wish/i.test(title) : /Signal Search|Exclusive Channel|W-Engine Channel|Bangboo Channel|An Outstanding Partner|Channels?\b/i.test(title);
    const base = { id: `${game}-ann-${a.ann_id}`, game, start: isoVN(start), end: isoVN(end), src: 'official', img: art(a) };
    if (web) base.url = web;
    // the in-game notice has no public web page: its official text goes with the item instead
    else base.notice = noticeText(VI[a.ann_id]?.text || text);
    if (approx) base.approxStart = true;
    if (isWish) {
      const f = game === 'gi' ? featuredGI(text, title) : featuredZZZ(text);
      const name = (title.match(/"([^"]+)"/) || [])[1] || title;
      const bannerType = /Chronicled/i.test(title) ? 'chronicled' : /Epitome|W-Engine|weapon/i.test(title) && !f.featured.length ? 'weapon' : /Bangboo|Outstanding Partner/i.test(title) ? 'bangboo' : 'character';
      const vt = viTitle(a.ann_id), viBanner = (vt.match(/["“]([^"”]+)["”]/) || [])[1];
      // 'UP Xác Suất Kiếm Đơn - Mảnh Trăng Ánh Sáng, Cung - Lời Thề Vàng Sương Giá!' -> weapon names in Vietnamese
      const viWeapon = bannerType === 'weapon' ? (vt.split(/UP Xác Suất/i)[1] || '').split(',').map(x => x.split(' - ').pop().replace(/[!.]+$/, '').trim()).filter(Boolean).join(' & ') : '';
      items.push({ ...base, kind: 'banner', bannerType, title: viBanner || name, titleEn: name, featured: f.featured, fourStar: f.fourStar, weapon: viWeapon || f.weapon || undefined });
    } else {
      const vt = viTitle(a.ann_id), viText = VI[a.ann_id]?.text || '';
      const paid = isPaidEvent(title, text, vt, viText);
      const amounts = paid ? '' : rewardOf(text);
      // no amounts in the text: take the items it names (a cosmetic is a reward, but not a free pull)
      const reward = paid ? '' : amounts || statedReward(text);
      const ev = { ...base, kind: 'event', title: (vt && shortTitleVi(vt)) || shortTitle(title), fullTitle: vt || title, titleEn: shortTitle(title), free: !!amounts || PULL_CURRENCY_RE.test(reward) };
      if (reward) ev.reward = reward;
      if (paid) ev.paid = true; // an older reward must not be carried onto it
      items.push(ev);
    }
  }
  if (game === 'zzz') items.push(...laterChannels(patch, items));
  // notices whose text was read: a record one of them no longer yields is wrong, not missing
  return { items, articles, patch, readIds: anns.filter(a => htmlToText(body[a.ann_id]?.content)).map(a => `${game}-ann-${a.ann_id}`), note: `${anns.length} thông báo, ${items.length} mục lịch${shift ? `, bù lệch ${shift} giờ` : ''}` };
}

// ZZZ: the version notice names every channel of the version; the notice of a channel opening in the
// second half comes out only shortly before. Until then that channel is shown as expected, from day 21.
export const LATER_DAY = 21;
export function laterChannels(patch, items) {
  if (!patch?.noticeVi) return [];
  const known = new Set(items.filter(i => i.game === 'zzz' && i.kind === 'banner').map(i => i.title.toLowerCase()));
  const running = items.filter(i => i.game === 'zzz' && i.kind === 'banner' && i.src === 'official' && !i.predicted);
  const end = running.length ? running.map(i => i.end).sort().pop() : isoVN(new Date(+patch.end - 15 * 6e4));
  const start = new Date(+patch.start + LATER_DAY * 864e5 + 6 * 36e5); // 12:00 server time
  const out = [], seen = new Set();
  for (const m of patch.noticeVi.matchAll(/(Người Đại Diện|W-Engine) Cấp S (.+?) \([^)]*\)\s*\n?\s*Có thể nhận được thông qua Chỉnh Kênh ["“]([^"”]+)["”]/g)) {
    const agent = m[1] === 'Người Đại Diện', name = m[2].trim(), ch = m[3].trim();
    if (known.has(ch.toLowerCase()) || seen.has(ch)) continue;
    seen.add(ch);
    out.push({ id: `zzz-ann-v${patch.ver}-later-${ch.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-')}`, game: 'zzz', kind: 'banner', bannerType: agent ? 'character' : 'weapon', title: ch, featured: agent ? [name] : [], weapon: agent ? undefined : name, start: isoVN(start), end, src: 'official', predicted: true, approxStart: true, note: `Có trong thông báo cập nhật ${patch.ver}; ngày mở là dự kiến (nửa sau phiên bản), chờ thông báo kênh chính thức` });
  }
  return out;
}

// Star Rail: one notice lists several Warps. Each paragraph names a banner, its 5-star (character or Light
// Cone), its 4-stars and its own "Event Period" (a start date or "After the Version X update", then the end).
const slugOf = t => String(t).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40);
export function warpsHSR(text, viText, { id, afterUpdate, art, ver, phase }) {
  const out = [];
  const heads = [...String(text).matchAll(/During the [“"]([^”"]+)[”"] (Character|Light Cone) (?:Collaboration |Event )*Warp/g)];
  // Vietnamese names of the banners, in the same order (only used when the count matches)
  const viNames = String(viText).split(/Trong thời gian Bước Nhảy [^\n"“]{0,40}?(?:Nhân Vật|Nón Ánh Sáng) /).slice(1).map(x => (x.match(/^["“]([^"”]+)["”]/) || [])[1]).filter(Boolean);
  const useVi = viNames.length === heads.length;
  heads.forEach((h, k) => {
    const para = String(text).slice(h.index, k + 1 < heads.length ? heads[k + 1].index : undefined);
    const isChar = h[2] === 'Character';
    const five = isChar ? (para.match(/limited 5-star (?:collaboration )?character ([^()\n]+?) \(/) || [])[1] : (para.match(/limited 5-star (?:collaboration )?Light Cone [“"](.+?) \([^)]*\)[,”"]/) || [])[1];
    const fourRaw = (para.match(/4-star (?:characters?|Light Cones?) (.+?) (?:will|would) be boosted/) || [])[1] || '';
    const four = isChar ? fourRaw.replace(/\s*\([^)]*\)/g, '').split(/,\s*(?:and\s+)?|\s+and\s+/).map(x => x.trim()).filter(Boolean) : [...fourRaw.matchAll(/[“"]([^”"(]+?)\s*\(/g)].map(m => m[1].trim());
    const r = findRange(para);
    if (!five || !r || !r.end) { console.log(`[hsr warp] bỏ qua "${h[1]}": ${five ? 'không đọc được thời gian' : 'không đọc được 5 sao'}`); return; }
    const start = r.start || (afterUpdate && (!r.afterVersion || r.afterVersion === ver) ? afterUpdate(r.afterVersion) : null);
    if (!start || !(start < r.end)) return;
    const name = (useVi ? viNames[k] : h[1]).trim();
    out.push({ id: `${id}-${slugOf(five)}`, game: 'hsr', kind: 'banner', bannerType: isChar ? 'character' : 'lightcone', title: name, titleEn: h[1], featured: isChar ? [five.trim()] : [], ...(isChar ? {} : { weapon: five.trim() }), fourStar: four, start: isoVN(start), end: isoVN(r.end), src: 'official', img: art || '', warpVer: ver, warpPhase: phase, pair: `${id}-p${isChar ? k : k - 1}` });
  });
  return out;
}
