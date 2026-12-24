'use strict';
{
// ---------- constants ----------
const G = {
  gi:  {n:'Genshin', c:'#F6BE4F', t:'#FBEBD0'},
  zzz: {n:'ZZZ', c:'#FF8352', t:'#FDE0D3'},
  hsr: {n:'Star Rail', c:'#6C9BF2', t:'#D9E5FB'},
  ww:  {n:'WuWa', c:'#4CC3BC', t:'#CFEFEC'},
  idv: {n:'Identity V', c:'#E0718F', t:'#F4D5DE'},
  pp:  {n:'Petit Planet', c:'#F49AC1', t:'#FBDCEA'},
  tft: {n:'TFT', c:'#9C88F0', t:'#E2DCFA'}
};
const BT = {character:'Nhân vật', weapon:'Vũ khí', lightcone:'Nón ánh sáng', chronicled:'Chronicled', outfit:'Trang phục', furniture:'Nội thất', costume:'Trang phục', essence:'Essence', bangboo:'Bangboo'};
const STATUS = {official:['Chính thức','st-official'], beta:['Beta','st-beta'], leak:['Unofficial','st-leak']};
const SRC = {official:'nguồn chính thức', wiki:'wiki cộng đồng', community:'nguồn cộng đồng, chưa có bài chính thức', rule:'tính theo chu kỳ phiên bản', sample:'dữ liệu mẫu, chưa xác minh'};
const TAGS = {update:['Bản cập nhật','#E2DCFA','#2E2370'], character:['Nhân vật','#FBDCEA','#7A1B47'], event:['Sự kiện','#DDF2E4','#1F6B3E'], media:['PV · Trailer','#FDE0D3','#7A2A08'], dev:['Dev Note','#D9E5FB','#1E3A7A'], release:['Ra mắt','#FDE0D3','#7A2A08'], sale:['Giảm giá','#DDF2E4','#1F6B3E'], news:['Tin tức','#F4D5DE','#6B1530']};
const WD = ['Chủ nhật','Thứ hai','Thứ ba','Thứ tư','Thứ năm','Thứ sáu','Thứ bảy'];
const NO_BANNER = ['idv'];
const KIND = {patch:'phiên bản', banner:'banner', event:'sự kiện', endgame:'endgame', livestream:'livestream'};

// ---------- local state (this device only) ----------
const LS = 'gacha-radar';
const load = () => { try { return JSON.parse(localStorage.getItem(LS) || '{}'); } catch (e) { return {}; } };
const L = Object.assign({claimed:[], used:[], daily:{key:'', done:[]}, starred:[], pulls:{}, spend:{}, seen:null, gamePage:'gi', showUnofficial:true}, load());
const save = () => { try { localStorage.setItem(LS, JSON.stringify(L)); } catch (e) {} };
const S = {game:'all', charTab:'soon', newsGame:null, newsLimit:6, D:null, err:null, fresh:new Set(), sync:'', crawlMsg:null, thWarn:null, tokMsg:null, focusTok:false, prevTab:'today', canBack:false};
let NOW = new Date();

// ---------- helpers ----------
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const safeUrl = u => typeof u === 'string' && u.startsWith('https://') ? u : '';
const safeImg = u => typeof u === 'string' && (/^img\/[\w./-]+$/.test(u) || u.startsWith('https://')) ? (u.startsWith('img/') ? 'data/' + u : u) : '';
const P = v => { if (!v) return null; const d = new Date(v); return isNaN(d) ? null : d; };
const hrs = d => (d - NOW) / 36e5;
// every date is shown in Vietnam time, whatever the device clock zone
const V = d => new Date(+d + 7*36e5), vd = d => V(d).getUTCDate(), vm = d => V(d).getUTCMonth(), vw = d => V(d).getUTCDay();
const dd = d => d ? String(vd(d)).padStart(2,'0') + '/' + String(vm(d)+1).padStart(2,'0') : '?';
const hm = d => String(V(d).getUTCHours()).padStart(2,'0') + ':' + String(V(d).getUTCMinutes()).padStart(2,'0');
const left = d => { const h = hrs(d); if (h < 1) return ['<1','giờ']; if (h < 48) return [Math.floor(h),'giờ']; return [Math.floor(h/24),'ngày']; };
const tog = (a, v) => a.includes(v) ? a.filter(x => x !== v) : [...a, v];
const inG = g => S.game === 'all' || g === S.game;
const gm = k => G[k] || {n:k || '?', c:'#C9C3DE', t:'#ECE8F6'};
const tick = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>';
const starSvg = on => `<svg width="22" height="22" viewBox="0 0 24 24" fill="${on?'currentColor':'none'}" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.6 5.6 6 .7-4.5 4.1 1.2 6L12 16.4 6.7 19.4l1.2-6L3.4 9.3l6-.7z"/></svg>`;
const newTag = id => S.fresh.has(id) ? '<span class="new">Mới</span>' : '';
const isUnofficial = u => !!(u && (u.status === 'leak' || u.src === 'community' || u.src === 'wiki'));
const upcomingTags = u => {
  if (!u) return '';
  if (u.status === 'leak' || u.src === 'community') return '<span class="tag st-leak">Unofficial</span>';
  if (u.src === 'wiki') return '<span class="tag" style="background:var(--bg);color:var(--mut);border:1px solid var(--line)">Wiki</span>';
  if (u.src === 'official') {
    const st = STATUS[u.status] || STATUS.official;
    return `<span class="tag ${st[1]}">${st[0]}</span>`;
  }
  return '<span class="tag st-leak">Unofficial</span>';
};
const upcomingSrcName = u => u.sourceName || (u.wiki ? 'Wiki' : u.src === 'official' ? 'Chính thức' : u.src === 'wiki' ? 'Wiki' : u.src === 'community' ? 'Cộng đồng' : '');
const upcomingSrcUrl = u => safeUrl(u.url) || safeUrl(u.wiki);
const upcomingAka = u => {
  const al = (Array.isArray(u.aliases) ? u.aliases : []).map(a => String(a || '').trim()).filter(Boolean);
  return (al.length ? `<div class="small">Còn gọi là ${al.map(esc).join(', ')}</div>` : '') + (u.npcBefore && u.status !== 'official' ? '<div class="small">Tên lúc ra mắt có thể khác</div>' : '');
};
const upcomingMeta = u => [u.rarity, u.element, u.path || u.weapon].filter(Boolean).join(' · ');
// official art when the crawler has downloaded it, a drawn placeholder otherwise
const por = (game, name, w, h, img, face) => {
  // face: square crop centred on the character's face, made by the crawler
  const src = safeImg(face) || safeImg(img), g = gm(game), pos = safeImg(face) ? ';object-position:50% 50%' : '';
  if (src) return `<img class="por" src="${esc(src)}" alt="${esc(name)}" style="width:${typeof w === 'number' ? w + 'px' : w};height:${h}px;background:linear-gradient(180deg,${g.t},${g.c})${pos}" loading="lazy">`;
  return `<svg class="por" width="${w}" height="${h}" viewBox="0 0 100 120" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${esc(name)}"><defs><linearGradient id="pg-${game}" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${g.t}"/><stop offset="1" stop-color="${g.c}"/></linearGradient></defs><rect width="100" height="120" fill="url(#pg-${game})"/><circle cx="82" cy="18" r="30" fill="#fff" opacity=".25"/><path d="M14 120c2-26 16-38 36-38s34 12 36 38z" fill="#1E1B3A" opacity=".85"/><circle cx="50" cy="56" r="21" fill="#1E1B3A" opacity=".85"/><path d="M29 52c4-16 38-20 43 0-8-6-30-7-43 0z" fill="${g.c}"/></svg>`;
};
const chips = () => `<div class="chips" role="group" aria-label="Lọc theo game">${[['all','Tất cả'], ...Object.entries(G).map(([k,g]) => [k,g.n])].map(([k,n]) => `<button class="chip" data-game="${k}" aria-pressed="${S.game===k}">${k!=='all'?`<span class="dot" style="background:${G[k].c}"></span>`:''}${esc(n)}</button>`).join('')}</div>`;

// ---------- data ----------
const D = () => S.D;
const items = () => D().items.filter(i => i.e > NOW);
const idsOf = u => [u.id, ...(Array.isArray(u.ids) ? u.ids : [])];
const namesOfU = u => [u.name, ...(Array.isArray(u.aliases) ? u.aliases : [])];
const pullsOf = u => { for (const i of idsOf(u)) if (L.pulls[i] !== undefined) return L.pulls[i]; return 0; };
const isStar = u => idsOf(u).some(i => L.starred.includes(i)) || namesOfU(u).some(n => (D().prefs.starred || []).includes(n));
const autoCode = c => (D().redeemed?.codes || {})[c.game + ':' + c.code] || null;
const DONE = ['claimed', 'already_claimed'], DEAD = ['region_locked', 'invalid', 'expired'];
const isUsed = c => L.used.includes(c.id) || DONE.includes(autoCode(c)?.status);
// a code the account can not use (other server, withdrawn): nothing to do, kept out of "chưa nhập"
const isDead = c => !L.used.includes(c.id) && DEAD.includes(autoCode(c)?.status);
const vnDay = d => new Date(+d + 8 * 36e5).toISOString().slice(0, 10); // HoYoLAB counts days in UTC+8

const DISCOVERED_MAX_AGE_MS = 14 * 864e5;
function mergeDisplayCodes(feedCodes, discoveredCodes, now = NOW) {
  const map = new Map();
  for (const raw of (feedCodes || [])) {
    if (!raw || !raw.game || !raw.code) continue;
    const code = String(raw.code).trim().toUpperCase();
    map.set(raw.game + ':' + code, Object.assign({}, raw, {code, e:P(raw.expires), id:'code-' + raw.game + '-' + code}));
  }
  const nowMs = +(now || new Date());
  for (const raw of (discoveredCodes || [])) {
    if (!raw || !raw.game || !raw.code) continue;
    const code = String(raw.code).trim().toUpperCase();
    const key = raw.game + ':' + code, prev = map.get(key);
    if (prev) { if (!prev.reward && raw.reward) prev.reward = raw.reward; continue; }
    const added = P(raw.addedAt);
    if (added && nowMs - +added > DISCOVERED_MAX_AGE_MS) continue;
    map.set(key, Object.assign({}, raw, {code, e:P(raw.expires), id:'code-' + raw.game + '-' + code}));
  }
  return [...map.values()];
}

function normalize(feed, offline, prefs, health, income, daily, games, redeemed, news) {
  // Identity V: seasons and events only, no essence banners or character tracking
  const its = (feed.items || []).filter(i => !(NO_BANNER.includes(i.game) && i.kind === 'banner')).map(i => Object.assign({}, i, {s:P(i.start), e:P(i.end)})).filter(i => i.s && i.e && i.e > i.s);
  // an endgame mode runs without a break: the next rounds follow on from the current one (about 2 months ahead)
  const horizon = Date.now() + 70 * 864e5, nextOf = (d, every) => every >= 28 && every <= 31 ? new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate(), d.getUTCHours(), d.getUTCMinutes())) : new Date(+d + every * 864e5);
  for (const i of its.filter(i => i.kind === 'endgame' && i.every > 0)) {
    for (let s = i.e, k = 0; +s < horizon && k < 12; k++) { const e = nextOf(s, i.every); its.push(Object.assign({}, i, {id:i.id + '~' + s.toISOString().slice(0, 10), s, e, start:s.toISOString(), end:e.toISOString(), cycle:true, summary:undefined})); s = e; }
  }
  const feedCodes = feed.codes || [];
  const codes = mergeDisplayCodes(feedCodes, redeemed && redeemed.discoveredCodes);
  const upcoming = (feed.upcoming || []).filter(u => !NO_BANNER.includes(u.game)).map(u => Object.assign({}, u, {d:P(u.date)}));
  const newsItems = Array.isArray(news?.items) ? news.items.filter(n => n && n.id && n.title).map(n => Object.assign({}, n, {d:P(n.date)})).sort((a,b) => (b.d || 0) - (a.d || 0)) : [];
  return {updatedAt:P(feed.updatedAt), items:its, codes, feedCodes, upcoming, floating:feed.floating || [], news:newsItems, offline:offline || {}, prefs:Object.assign({starred:[], wishlist:[], newsGames:[], crawl:{}}, prefs), health:(health && health.games) || {}, steamHealth:(health && health.steam) || {}, income:income || {games:{}}, daily:daily || {tasks:[]}, games:games || {}, redeemed:redeemed || {updatedAt:null, cookieStatus:'unconfigured', daily:{}, codes:{}}};
}

async function fetchJson(path) {
  const r = await fetch(path, {cache:'no-cache'});
  if (!r.ok) throw new Error(path + ' ' + r.status);
  return r.json();
}

async function loadData() {
  try {
    const [feed, offline, prefs, health, income, daily, games, redeemed, news] = await Promise.all(['feed','offline','prefs','health','rules/income','rules/daily','games','redeemed','news'].map(p => fetchJson('data/' + p + '.json').catch(e => p === 'feed' ? Promise.reject(e) : null)));
    S.D = normalize(feed, offline, prefs, health, income, daily, games, redeemed, news);
    S.err = null;
    // "Mới": ids not present the last time the app was opened
    const ids = [...S.D.items.filter(i => !i.cycle).map(i => i.id), ...S.D.codes.map(c => c.id), ...S.D.upcoming.map(u => u.id)];
    if (Array.isArray(L.seen)) { const old = new Set(L.seen); S.fresh = new Set(ids.filter(id => !old.has(id))); }
    L.seen = ids; save();
  } catch (e) {
    S.err = 'Không tải được dữ liệu (' + (e && e.message || 'lỗi mạng') + ').';
  }
  render();
}

// ---------- pull planner ----------
// '450 Primogem' or 'Primogem ×450' (several entries are summed).
// Canonical pull currency list lives in crawler/lib/currencies.mjs and data/rules/income.json.
const amt = r => {
  const t = String(r || ''), n = x => +String(x).replace(/[.,]/g, '');
  const names = [...new Set(['Primogem', 'Polychrome', 'Astrite', 'Stellar Jade', ...Object.values(D()?.income?.games || {}).map(g => g.currency).filter(Boolean)])];
  const alt = names.map(s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  const cur = [...t.matchAll(new RegExp(`([\\d.,]+)\\s*(?:${alt})|(?:${alt})s?\\s*[×x]\\s*([\\d.,]+)`, 'gi'))].reduce((a, m) => a + n(m[1] || m[2]), 0);
  // a Star Rail Pass is one pull (160 Stellar Jade)
  const pass = [...t.matchAll(/Star Rail (?:Special )?Passes?\s*[×x]\s*([\d.,]+)/gi)].reduce((a, m) => a + n(m[1]) * 160, 0);
  return cur + pass;
};
const spend = g => Object.assign({card:false, bp:false}, L.spend[g]);
function plan(u) {
  const inc = D().income.games[u.game], have = pullsOf(u);
  if (!inc || !u.d) return {have, total:have, parts:[]};
  const days = Math.max(0, (u.d - NOW) / 864e5), sp = spend(u.game), parts = [];
  parts.push(['Nhiệm vụ hằng ngày', inc.daily * days]);
  if (sp.card) parts.push([inc.card[0], inc.card[1] * days]);
  if (sp.bp) parts.push([inc.bp[0], inc.bp[1] / (D().income.patchDays || 42) * days]);
  const ev = items().filter(i => i.game === u.game && i.kind === 'event' && i.free && i.s < u.d && !L.claimed.includes(i.id)).reduce((a, i) => a + amt(i.reward), 0);
  parts.push(['Quà event chưa nhận', ev]);
  let eg = 0;
  for (const i of items().filter(i => i.game === u.game && i.kind === 'endgame' && !i.cycle && i.s < u.d)) {
    const r = amt(i.reward); if (!L.claimed.includes(i.id)) eg += r;
    if (i.every > 0) for (let st = +i.e; st < +u.d; st += i.every * 864e5) eg += r;
  }
  parts.push(['Endgame (thưởng tối đa)', eg]);
  const ps = parts.map(([n, v]) => [n, v / 160]);
  return {have, parts:ps, total:Math.floor(have + ps.reduce((a, [, v]) => a + v, 0))};
}

// ---------- Hôm nay ----------
// HoYoverse and Kuro games start a new day at 04:00 server time (UTC+8), 03:00 in Vietnam
const nextReset = () => { const v = V(NOW); let r = new Date(Date.UTC(v.getUTCFullYear(), v.getUTCMonth(), v.getUTCDate(), 3) - 7*36e5); if (r <= NOW) r = new Date(+r + 864e5); return r; };
const clock = ms => { const t = Math.max(0, Math.floor(ms / 1000)); return [Math.floor(t / 3600), Math.floor(t % 3600 / 60), t % 60].map(x => String(x).padStart(2, '0')).join(':'); };
function viewToday() {
  const due = items().filter(i => (i.kind === 'event' && i.free || i.kind === 'endgame') && i.s <= NOW && hrs(i.e) <= 72 && inG(i.game)).sort((a,b) => a.e - b.e);
  const codes = D().codes.filter(c => (!c.e || c.e > NOW) && inG(c.game)).sort((a,b) => (a.e || Infinity) - (b.e || Infinity));
  const dead = codes.filter(isDead), open = codes.filter(c => !isUsed(c) && !isDead(c)), used = codes.filter(c => isUsed(c));
  const stars = D().upcoming.filter(u => isStar(u) && inG(u.game)).sort((a,b) => (a.d || Infinity) - (b.d || Infinity));
  const days = {};
  for (const i of items()) { if (!inG(i.game) || i.s <= NOW || hrs(i.s) > 7*24) continue; const k = dd(i.s); (days[k] = days[k] || {d:i.s, l:[]}).l.push(i); }
  let h = `<div class="top"><div><div class="sub">${WD[vw(NOW)]} ${dd(NOW)}</div><h1>Hôm nay có gì?</h1></div>${S.fresh.size ? `<span class="new">${S.fresh.size} mới</span>` : ''}</div>`;
  h += `<div class="reset"><span>Ngày mới trong game sau</span><b class="num" id="rclock">${clock(nextReset() - NOW)}</b><span class="small">03:00 giờ VN · Genshin, ZZZ, Star Rail, WuWa, Petit Planet</span></div>${chips()}`;
  let colA = `<section><div class="sechead"><h2>Nhận trước khi hết hạn</h2><span class="small">${due.filter(d => !L.claimed.includes(d.id)).length} việc</span></div>` + (due.length ? `<div class="tickets">${due.map(i => { const g = gm(i.game), [n,u] = left(i.e), done = L.claimed.includes(i.id); return `<article class="ticket${done?' done':''}" style="background:${g.c}"><div class="kind"><span>${esc(g.n)}</span><span>${i.kind === 'endgame' ? 'Endgame sắp kết thúc' : 'Quà sắp hết hạn'}</span></div><div class="row" style="gap:5px;align-items:baseline"><span class="num">${n}</span><span style="font-weight:600">${u} nữa</span></div><div class="tear">${esc(i.title)}</div>${i.reward ? `<div class="rw">${esc(i.reward)}</div>` : ''}<button class="claim" data-claim="${esc(i.id)}" aria-pressed="${done}">${done ? tick + ' Đã nhận' : 'Đánh dấu đã nhận'}</button></article>`; }).join('')}</div>` : `<div class="empty">Không có quà nào hết hạn trong 3 ngày tới.</div>`) + `</section>`;
  colA += `<section><div class="sechead"><h2>Nhân vật đang chờ</h2><a href="#chars" class="small">Chọn thêm</a></div>` + (stars.length ? `<div class="list">${stars.map(waitCard).join('')}</div>` : `<div class="empty">Chưa theo dõi nhân vật nào. Vào tab Nhân vật và chạm ngôi sao.</div>`) + `</section>`;
  const dk = Object.values(days).sort((a,b) => a.d - b.d);
  let colB = dk.length ? `<section><h2 style="margin-bottom:6px">7 ngày tới</h2><div class="card">${dk.map(x => `<div class="day"><div class="d"><b>${vd(x.d)}</b><span class="small">${['CN','T2','T3','T4','T5','T6','T7'][vw(x.d)]}</span></div><div>${x.l.sort((a,b) => a.s - b.s).map(i => `<button class="ag" data-item="${esc(i.id)}"><span class="dot" style="background:${gm(i.game).c}"></span><span class="grow"><b style="font-weight:600">${esc(gm(i.game).n)}</b> ${KIND[i.kind]}: ${esc((i.featured || []).length ? i.featured.join(' & ') : i.title)}${i.predicted ? ' <span class="small">(dự kiến)</span>' : ''}</span><span class="small">${hm(i.s)}</span></button>`).join('')}</div></div>`).join('')}</div></section>` : '';
  // codes last: compact two-column cards, used ones folded away
  const stamps = autoStamps();
  if (stamps) colB += stamps;
  if (codes.length) colB += codeSection(open, used, dead, 'Code đổi quà');
  return h + `<div class="split"><div class="col">${colA}</div><div class="col">${colB}</div></div>` + newsSection();
}
function starredNewsGames() {
  const gs = new Set();
  for (const u of (D().upcoming || [])) if (isStar(u) && G[u.game]) gs.add(u.game);
  for (const s of (D().prefs?.starred || [])) if (G[s]) gs.add(s);
  return [...gs];
}
function newsCard(n) {
  const g = gm(n.game), t = TAGS[n.tag] || TAGS.news, img = safeImg(n.img), url = safeUrl(n.url);
  return `<article class="card ncard">${img ? `<img class="nimg" src="${esc(img)}" alt="" loading="lazy">` : ''}<div class="nbody"><div class="row nmeta"><span class="tag" style="background:${t[1]};color:${t[2]}">${esc(t[0])}</span><span class="small nmeta-g"><span class="dot" style="background:${g.c}"></span>${esc(g.n)}</span>${n.d ? `<span class="small">${dd(n.d)}</span>` : ''}</div><div class="ntitle">${esc(n.title)}</div>${n.summary ? `<div class="small clamp">${esc(n.summary)}</div>` : ''}${url ? `<a class="small nlink" href="${esc(url)}" target="_blank" rel="noopener">Đọc bài gốc ↗</a>` : ''}</div></article>`;
}
function newsSection() {
  const all = D().news || [];
  if (!all.length) return '';
  const present = Object.keys(G).filter(k => all.some(n => n.game === k));
  const starG = starredNewsGames().filter(k => present.includes(k));
  let active = S.newsGame;
  if (!active) active = S.game !== 'all' ? S.game : (starG.length ? 'starred' : 'all');
  if (active === 'starred' && !starG.length) active = 'all';
  const filtered = active === 'all' ? all : active === 'starred' ? all.filter(n => starG.includes(n.game)) : all.filter(n => n.game === active);
  const shown = filtered.slice(0, S.newsLimit);
  const rem = Math.max(0, filtered.length - shown.length);
  const filterBtns = [
    ...(starG.length ? [['starred', 'Đang theo dõi', null]] : []),
    ['all', 'Tất cả', null],
    ...present.map(k => [k, G[k].n, G[k].c])
  ];
  return `<section class="news-sec"><div class="sechead"><h2>Bảng tin</h2><span class="small">${filtered.length} tin</span></div><div class="chips" role="group" aria-label="Lọc bảng tin theo game">${filterBtns.map(([k, lab, col]) => `<button class="chip" data-ngame="${k}" aria-pressed="${active === k}">${col ? `<span class="dot" style="background:${col}"></span>` : ''}${esc(lab)}</button>`).join('')}</div>${shown.length ? `<div class="news-grid">${shown.map(newsCard).join('')}</div>${rem ? `<button class="btn soft nmore" data-news-more>Xem thêm (còn ${rem} tin)</button>` : ''}` : '<div class="empty">Chưa có tin mới cho game này.</div>'}</section>`;
}
const ICON = {
  copy: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2"/><path d="M5 15V5a2 2 0 0 1 2-2h10"/></svg>',
  done: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  undo: '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 14L4 9l5-5"/><path d="M4 9h11a5 5 0 0 1 0 10h-3"/></svg>'
};
const bolt = '<svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M13 2L4 14h6l-1 8 9-12h-6z"/></svg>';
const runBtn = () => token() ? `<button class="btn go" data-redeem-open>${bolt}Nhập ngay</button>` : '';
const REDEEM_GAMES = ['pp', 'gi', 'zzz', 'hsr'];

// "Tự động hôm nay": one stamp per game for the daily check-in
function autoStamps(onlyGame) {
  const rd = D().redeemed || {}, daily = rd.daily || {}, today = vnDay(NOW);
  const list = onlyGame ? (REDEEM_GAMES.includes(onlyGame) ? [onlyGame] : []) : REDEEM_GAMES.filter(g => inG(g));
  if (!list.length || (rd.cookieStatus === 'unconfigured' && !Object.keys(daily).length)) return '';
  let bad = rd.cookieStatus === 'expired', last = null;
  const tiles = list.map(g => {
    const d = daily[g], gi = D().games[g] || {}, name = gm(g).n, icon = gi.icon ? `<img src="${esc(safeImg(gi.icon))}" alt="">` : `<span class="gdot" style="background:${gm(g).c}"></span>`;
    const fresh = d && d.date === today;
    let stamp = '', rw = '<span class="small">Chờ điểm danh</span>', warn = false, fix = '';
    if (fresh && d.status === 'claimed') { stamp = tick; rw = esc(d.reward || 'Đã điểm danh'); const t = P(d.at); if (t && (!last || t > last)) last = t; }
    else if (fresh && d.status === 'geetest') { stamp = '!'; warn = true; rw = 'Cần xác minh'; fix = '<a class="fix" href="https://www.hoyolab.com/home" target="_blank" rel="noopener">Mở HoYoLAB</a>'; }
    else if (fresh && d.status === 'error') { stamp = '!'; warn = true; rw = 'Lỗi tạm thời, sẽ thử lại'; }
    else if (fresh && d.status === 'no_account') { rw = 'Chưa có tài khoản game'; }
    if (warn) bad = true;
    return `<div class="st${warn ? ' warn' : ''}${fresh ? '' : ' wait'}">${stamp ? `<span class="stamp">${stamp}</span>` : ''}${icon}<div class="in"><div class="gn">${esc(name)}</div><div class="rw">${rw}</div>${fix}</div></div>`;
  }).join('');
  const exp = rd.cookieStatus === 'expired' ? `<div class="note"><b>Cookie HoYoLAB đã hết hạn.</b> Điểm danh và nhập code tạm dừng cho tới khi bạn cập nhật secret HOYO_COOKIES. <a href="https://github.com/${GH.repo}/settings/secrets/actions" target="_blank" rel="noopener">Mở trang secrets</a></div>` : '';
  return `<section><div class="autohead"><h2>Tự động hôm nay</h2><span class="small"><i class="pulse${bad ? ' bad' : ''}"></i>${last ? 'Điểm danh lúc ' + hm(last) : 'Chưa điểm danh hôm nay'}</span></div><div class="stamps${list.length === 1 ? ' one' : ''}" style="--n:${list.length}">${tiles}</div>${exp}</section>`;
}
// the three groups of codes: still to enter, entered, unusable for this account
function codeSection(open, used, dead, title) {
  const autoToday = [...open, ...used, ...dead].filter(c => { const a = autoCode(c); return a && DONE.includes(a.status) && a.status === 'claimed' && vnDay(P(a.at) || 0) === vnDay(NOW); }).length;
  const list = open.length ? `<div class="codes${open.length === 1 ? ' one' : ''}">${open.map(codeCard).join('')}</div>` : '<div class="empty">Đã nhập hết code.</div>';
  return `<section><div class="sechead"><h2>${title}</h2>${runBtn() || `<span class="small">${open.length} cần nhập</span>`}</div>${runBtn() ? `<div class="small" style="margin:-4px 0 8px">${open.length} cần nhập</div>` : ''}${autoToday ? `<div class="small" style="margin:0 0 8px">Hôm nay tự nhập ${autoToday} code</div>` : ''}${list}${used.length ? `<details class="usedc"><summary>Đã nhập (${used.length})</summary><div class="codes">${used.map(codeCard).join('')}</div></details>` : ''}${dead.length ? `<details class="usedc"><summary>Không dùng được cho bạn (${dead.length})</summary><div class="codes">${dead.map(codeCard).join('')}</div></details>` : ''}</section>`;
}
function codeCard(c) {
  const a = autoCode(c), autoDone = !!(a && DONE.includes(a.status)), used = L.used.includes(c.id) || autoDone, dead = isDead(c);
  const exp = c.e ? `<span style="color:${hrs(c.e) < 48 ? 'var(--warn)' : 'inherit'}">hết hạn ${dd(c.e)}</span>` : 'chưa rõ hạn';
  const badge = autoDone ? `<span class="cc-tag auto-ok">Tự động${P(a.at) ? ' ' + dd(P(a.at)) : ''}</span>`
    : a?.status === 'in_game_only' ? `<span class="cc-tag auto-warn">Nhập trong game</span>`
    : a?.status === 'region_locked' ? `<span class="cc-tag srv">Server khác</span>`
    : a?.status === 'invalid' || a?.status === 'expired' ? `<span class="cc-tag srv">Hết hiệu lực</span>` : '';
  return `<div class="cc${used || dead ? ' used' : ''}${c.code.length > 13 ? ' wide' : ''}"><div class="code">${esc(c.code)}</div><div class="cc-t"><div class="small">${esc(gm(c.game).n)} · ${exp}</div>${c.reward ? `<div class="small cc-r">${esc(c.reward)}</div>` : ''}${badge}</div><div class="cc-b"><button class="ib" data-copy="${esc(c.code)}" aria-label="Copy code ${esc(c.code)}" title="Copy">${ICON.copy}</button><button class="ib" data-used="${esc(c.id)}" aria-label="${used ? 'Bỏ đánh dấu đã nhập' : 'Đánh dấu đã nhập'}" title="${used ? 'Bỏ đánh dấu' : 'Đã nhập'}">${used ? ICON.undo : ICON.done}</button></div></div>`;
}
function waitCard(u) {
  const g = gm(u.game), p = plan(u).total, on = u.d && u.d <= NOW, [n,un] = u.d ? left(u.d) : ['?',''];
  const pct = Math.min(100, p / 180 * 100), col = p >= 90 ? 'var(--ok)' : g.c;
  const whenTxt = u.when || (u.version ? 'Phiên bản ' + u.version : '');
  return `<button class="wait card" data-plan="${esc(u.id)}">${por(u.game, u.name, 64, 76, u.img, u.face)}<div><div class="row" style="gap:6px;flex-wrap:wrap"><span style="font-weight:600;line-height:1.25">${esc(u.name)}</span>${isUnofficial(u) ? upcomingTags(u) : ''}</div>${upcomingAka(u)}<div class="small">${esc(g.n)}${whenTxt ? ', ' + esc(whenTxt) : ''}</div>${D().income.games[u.game] && u.d ? `<div class="meter" aria-hidden="true"><span style="width:${pct}%;background:${col}"></span><i style="left:50%"></i></div><div class="small" style="margin-top:3px">Ngày ra có khoảng <b style="color:var(--ink)">${p} lượt</b>${p >= 180 ? ', đủ chắc chắn có' : p >= 90 ? ', đã qua mốc 90' : `, thiếu ${90 - p} lượt tới mốc 90`}</div>` : ''}</div><div style="text-align:center"><div class="num" style="font-size:30px;line-height:1">${on ? 'Đang' : n}</div><div class="small">${on ? 'chạy' : u.d ? un + ' nữa' : 'chưa có ngày'}</div></div></button>`;
}

// ---------- Lịch ----------
const MC = document.createElement('canvas').getContext('2d');
const textW = t => { MC.font = '600 12px Lexend, system-ui, sans-serif'; return MC.measureText(t).width * 1.08; };
function viewCalendar() {
  const span = 60, ppd = 32, back = 3; // always 2 months, scroll sideways
  const vn = V(NOW), t0 = new Date(Date.UTC(vn.getUTCFullYear(), vn.getUTCMonth(), vn.getUTCDate() - back) - 7*36e5), days = span + back, t1 = new Date(+t0 + days*864e5);
  const W = days * ppd, x = d => Math.max(0, Math.min(W, (d - t0) / 864e5 * ppd)), wd = ['CN','T2','T3','T4','T5','T6','T7'];
  let head = '', grid = '';
  for (let k = 0; k < days; k++) { const d = new Date(+t0 + k*864e5), we = vw(d) % 6 === 0;
    head += `<div class="tday${k === back ? ' today' : ''}" style="left:${k*ppd}px;width:${ppd}px"><b>${vd(d) === 1 ? '1/' + (vm(d)+1) : vd(d)}</b><span>${ppd > 30 || k % 2 === 0 ? wd[vw(d)] : ''}</span></div>`;
    grid += `<i class="vl${we ? ' wk' : ''}" style="left:${k*ppd}px;width:${ppd}px"></i>`; }
  const rows = Object.entries(G).filter(([k]) => inG(k)).map(([k,g]) => {
    const list = D().items.filter(i => i.game === k && i.s < t1 && i.e > t0);
    let html = '';
    for (const kinds of [['patch','livestream'],['banner'],['endgame'],['event']]) {
      const grp = list.filter(i => kinds.includes(i.kind)).sort((a,b) => a.s - b.s), lanes = [];
      for (const i of grp) {
        const a0 = x(i.s), point = i.kind === 'livestream', b0 = point ? a0 : Math.max(a0 + 18, x(i.e)), w = b0 - a0;
        let lab = (i.s < t0 && !point ? '◂ ' : '') + (i.kind === 'banner' ? ((i.featured || []).length ? i.featured.join(' & ') : i.weapon ? (i.bannerType === 'lightcone' ? 'Nón ánh sáng ' : 'Vũ khí ') + i.weapon : (BT[i.bannerType] || '') + ' ' + i.title) : i.title) + (i.predicted ? ' (dự kiến)' : '');
        // a long version name under a livestream mark loses its quoted subtitle rather than being covered
        if (i.kind === 'patch' && grp.some(o => o.kind === 'livestream' && x(o.s) > a0 + 40 && x(o.s) < a0 + textW(lab) + 18)) lab = lab.replace(/\s*"[^"]*"/, '');
        const tw = point ? 4 : textW(lab) + 18, bw = point ? 0 : Math.max(w, tw);
        const occ = point ? a0 + tw + 14 : a0 + bw;
        // livestreams sit on the version bar itself instead of taking a row
        // each endgame mode keeps its own row, its rounds one after another
        let li = point && lanes.length ? 0 : i.kind === 'endgame' ? lanes.findIndex(l => l.key === i.title) : lanes.findIndex(l => l.end <= a0 + 2); if (li < 0) { lanes.push({end:0, html:'', key:i.title}); li = lanes.length - 1; }
        const id = esc(i.id), pred = i.predicted ? ';border-style:dashed;opacity:.8' : '';
        let el;
        if (point) el = `<button class="mk" data-item="${id}" aria-label="${esc(lab)}" title="${esc(lab)}" style="left:${a0-9}px"><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="${g.c}"/><path d="M10 8l6 4-6 4z" fill="#1E1B3A"/></svg></button>`;
        else {
          const st = i.kind === 'banner' ? `background:${g.c};border-color:${g.c}` : i.kind === 'event' ? `background:var(--card);border-color:${g.c}` : i.kind === 'endgame' ? `background:repeating-linear-gradient(90deg,${g.t} 0 10px,var(--card) 10px 14px);border-color:${g.c};border-style:dotted` : `background:repeating-linear-gradient(135deg,${g.c} 0 5px,${g.t} 5px 10px);border-color:${g.c}`;
          const cls = i.kind === 'event' ? ' ev' : i.kind === 'patch' ? ' pt' : '';
          // a short event is drawn wide enough for its name
          // a livestream mark over the start of a version name pushes the name past it
          const lm = i.kind === 'patch' ? grp.filter(o => o.kind === 'livestream').map(o => x(o.s) - a0).filter(d => d > -12 && d < 40).sort((p, q) => q - p)[0] : undefined;
          el = `<button class="gbar${cls}${bw > w ? ' grown' : ''}" data-item="${id}" data-x="${a0}" data-w="${bw}" aria-label="${esc(lab)}" style="left:${a0}px;width:${bw}px;${st}${pred}"><span class="gl"${lm !== undefined ? ` style="margin-left:${Math.max(3, lm + 14)}px"` : ''}>${esc(lab)}</span></button>`;
        }
        lanes[li].html += el; if (!(point && li === 0 && lanes[0].end > a0)) lanes[li].end = Math.max(lanes[li].end, occ);
      }
      html += lanes.map(l => `<div class="lane">${l.html}</div>`).join('');
    }
    return `<div class="gname" style="width:${W}px"><span><span class="dot" style="background:${g.c}"></span>${esc(g.n)}</span></div>${html || '<div class="lane small" style="padding-left:10px">Chưa có dữ liệu</div>'}`;
  }).join('');
  return `<div class="top"><h1>Lịch game</h1></div>${chips()}
  <div class="thwrap" aria-hidden="true"><div class="thead" id="th" style="width:${W}px">${head}</div></div><div class="gwrap" id="gw"><div class="gin" style="width:${W}px"><div class="gbody">${grid}<i class="nowl" style="left:${x(NOW)}px"></i>${rows}</div></div></div>
  <div class="legend"><span><i style="width:18px;height:12px;border-radius:4px;background:#9C88F0"></i>Banner</span><span><i style="width:18px;height:12px;border-radius:4px;border:2px solid #9C88F0"></i>Sự kiện</span><span><i style="width:18px;height:12px;border-radius:4px;background:repeating-linear-gradient(135deg,#9C88F0 0 3px,#E2DCFA 3px 6px)"></i>Phiên bản</span><span><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2l9 10-9 10-9-10z" fill="#9C88F0"/></svg>Endgame</span><span><svg width="14" height="14" viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="10" fill="#9C88F0"/></svg>Livestream</span><span><i style="width:18px;height:12px;border-radius:4px;border:2px dashed #9C88F0"></i>Dự kiến</span></div>`;
}

// ---------- Nhân vật ----------
function viewChars() {
  const allSoon = D().upcoming.filter(u => inG(u.game) && (!u.d || u.d > NOW)).sort((a,b) => (a.d || Infinity) - (b.d || Infinity));
  const showU = L.showUnofficial !== false;
  const unoffCnt = allSoon.filter(isUnofficial).length;
  const soon = showU ? allSoon : allSoon.filter(u => !isUnofficial(u));
  const running = items().filter(i => i.kind === 'banner' && i.s <= NOW && inG(i.game));
  let h = `<div class="top"><div><h1>Nhân vật</h1><div class="sub">Chạm ngôi sao để theo dõi và lên kế hoạch tích lượt</div></div></div>${chips()}<div class="seg" role="group"><button data-ctab="soon" aria-pressed="${S.charTab === 'soon'}">Sắp ra (${soon.length})</button><button data-ctab="live" aria-pressed="${S.charTab === 'live'}">Đang có banner (${running.length})</button></div>`;
  if (S.charTab === 'soon') {
    if (!showU && unoffCnt) h += `<div class="small ch-hint">Đang ẩn ${unoffCnt} tin unofficial · <a href="#settings">đổi trong Cài đặt</a></div>`;
    h += soon.length ? `<div class="chargrid">${soon.map(u => {
      const on = isStar(u), meta = upcomingMeta(u), sn = upcomingSrcName(u), su = upcomingSrcUrl(u), fs = P(u.firstSeen);
      const srcs = Array.isArray(u.sources) ? u.sources.filter(Boolean) : [];
      const srcCntHtml = srcs.length > 1 ? `<span title="${esc(srcs.join(', '))}">${srcs.length} nguồn</span>` : '';
      const whenTxt = u.when || (u.version ? 'Phiên bản ' + u.version : '');
      const srcHtml = sn ? (su ? `<a href="${esc(su)}" target="_blank" rel="noopener">${esc(sn)} ↗</a>` : `<span>${esc(sn)}</span>`) : (su ? `<a href="${esc(su)}" target="_blank" rel="noopener">Nguồn ↗</a>` : '');
      return `<article class="ch">${por(u.game, u.name, '100%', 150, u.img, u.face)}<button class="star" data-star="${esc(u.id)}" aria-pressed="${on}" aria-label="Theo dõi ${esc(u.name)}">${starSvg(on)}</button><div class="info"><div class="row" style="gap:5px;flex-wrap:wrap">${upcomingTags(u)}${newTag(u.id)}</div><button class="ch-nm nm" data-plan="${esc(u.id)}">${esc(u.name)}</button>${upcomingAka(u)}<div class="small"><span class="dot" style="background:${gm(u.game).c};display:inline-block;margin-right:5px"></span>${esc(gm(u.game).n)}${whenTxt ? ', ' + esc(whenTxt) : ''}</div>${meta ? `<div class="small">${esc(meta)}</div>` : ''}<div class="small" style="color:var(--ink);font-weight:600">${u.d ? 'Từ ' + dd(u.d) : 'Chưa có ngày'}</div>${srcHtml || srcCntHtml || fs ? `<div class="small ch-src">${srcHtml}${srcCntHtml}${fs ? `<span>Thấy ${dd(fs)}</span>` : ''}</div>` : ''}</div></article>`;
    }).join('')}</div>` : `<div class="empty">${unoffCnt && !showU ? 'Các nhân vật sắp ra hiện đều là tin unofficial (đang ẩn). <a href="#settings">Bật lại trong Cài đặt</a>.' : 'Chưa có nhân vật sắp ra cho game này.'}</div>`;
  } else h += running.length ? `<div class="bgrid">${running.map(bannerCard).join('')}</div>` : `<div class="empty">Không có banner nào đang chạy.</div>`;
  return h;
}

// the whole banner art, never cropped; the character portrait when a banner has no art
function bannerCard(i) {
  const g = gm(i.game), [n,u] = left(i.e), nm = (i.featured || []).join(' & ') || (i.weapon ? i.weapon : i.title), art = safeImg(i.img);
  const pic = art && !String(i.imgSrc || '').includes('nocookie') ? `<img class="bart" src="${esc(art)}" alt="" loading="lazy">` : `<div class="bpor">${por(i.game, nm, '100%', 160, i.img, i.portrait)}</div>`;
  return `<button class="bcard card" data-item="${esc(i.id)}">${pic}<div class="bmeta"><div><span class="tag st-live">${esc(BT[i.bannerType] || 'Banner')}</span> <span class="small">${esc(g.n)}</span><div style="font-weight:600;margin-top:4px;line-height:1.3">${esc(nm)}</div>${nm !== i.title ? `<div class="small">${esc(i.title)}</div>` : ''}<div class="small">tới ${dd(i.e)} ${hm(i.e)}${i.predicted ? ' (dự kiến)' : ''}</div></div><div style="text-align:center;flex:none"><div class="num" style="font-size:28px;line-height:1">${n}</div><div class="small">${u} nữa</div></div></div></button>`;
}

// ---------- Game ----------
function viewGames() {
  const k = G[L.gamePage] ? L.gamePage : 'gi', g = G[k], all = D().items.filter(i => i.game === k), hl = D().health;
  const cur = all.filter(i => i.kind === 'patch' && i.s <= NOW && i.e > NOW).sort((a,b) => b.s - a.s)[0], next = all.filter(i => i.kind === 'patch' && i.s > NOW).sort((a,b) => a.s - b.s)[0];
  const pct = cur ? Math.round((NOW - cur.s) / (cur.e - cur.s) * 100) : 0;
  const eg = all.filter(i => i.kind === 'endgame' && !i.cycle && i.e > NOW), ls = all.filter(i => i.kind === 'livestream' && i.e > NOW).sort((a,b) => a.s - b.s)[0];
  const bn = items().filter(i => i.game === k && i.kind === 'banner' && i.s <= NOW), codes = D().codes.filter(c => c.game === k && (!c.e || c.e > NOW));
  const hg = hl[k] || {}, ok = hg.status === 'ok' || hg.status === 'migrated';
  const games = Object.entries(G);
  let h = `<div class="top"><h1>Game</h1></div><div class="gicons" role="group" aria-label="Chọn game" style="--n:${games.length}">${games.map(([kk,gg]) => { const ic = safeImg((D().games[kk] || {}).icon); return `<button class="gi" data-gp="${kk}" aria-pressed="${kk === k}" style="--gc:${gg.c}">${ic ? `<img src="${esc(ic)}" alt="" width="56" height="56">` : `<span class="gi-f" style="background:${gg.c}">${esc(gg.n.slice(0, 2))}</span>`}<span>${esc(gg.n)}</span></button>`; }).join('')}</div>`;
  const art = cur && safeImg(cur.img);
  h += `<section class="hero" style="background:${g.c}">${art ? `<img class="vart" src="${esc(art)}" alt="Art phiên bản ${esc(cur.title)}" loading="lazy">` : ''}<div class="row" style="justify-content:space-between;align-items:flex-start"><div><div style="font-size:13px;font-weight:600">${esc(g.n)} đang ở</div><div class="num" style="font-size:26px;line-height:1.1">${esc(cur ? cur.title : 'Chưa rõ phiên bản')}</div></div>${cur ? `<div style="text-align:right"><div class="num" style="font-size:34px;line-height:1">${left(cur.e)[0]}</div><div style="font-size:12px">${left(cur.e)[1]} còn lại</div></div>` : ''}</div>${cur ? `<div class="vbar" role="img" aria-label="Đã qua ${pct}% phiên bản"><span style="width:${pct}%"></span></div><div class="row" style="justify-content:space-between;font-size:13px"><span>${dd(cur.s)}</span><span>${dd(cur.e)}</span></div>` : ''}${next ? `<div style="font-size:14px">Tiếp theo: <b>${esc(next.title)}</b>, ${WD[vw(next.s)].toLowerCase()} ${dd(next.s)}${next.predicted ? ' (dự kiến)' : ''}</div>` : ''}</section>`;
  if (ls || eg.length) h += `<section class="card"><h2 style="margin-bottom:8px">Mốc quan trọng</h2><div class="kv">${ls ? `<span>${esc(ls.title)}${ls.predicted ? ' (dự kiến)' : ''}</span><b>${dd(ls.s)} ${hm(ls.s)}</b>` : ''}${eg.map(i => `<span>${esc(i.title)} kết thúc<br><span class="small">${esc(i.recur || '')}${i.reward ? ', ' + esc(i.reward) : ''}</span></span><b>${dd(i.e)}</b>`).join('')}</div></section>`;
  // every event of the game: running now, then coming
  const evs = all.filter(i => (i.kind === 'event' || i.kind === 'endgame') && i.e > NOW).sort((a,b) => a.s - b.s);
  const evRow = i => `<button class="evr" data-item="${esc(i.id)}"><span class="evd"><b>${dd(i.s)}</b><span>${dd(i.e)}</span></span><span class="grow"><span class="evt">${esc(i.title)}${i.kind === 'endgame' ? ' <span class="tag st-beta">Endgame</span>' : ''}</span>${i.reward ? `<span class="small">Quà: ${esc(i.reward)}</span>` : ''}${i.summary && i.kind !== 'endgame' ? `<span class="small evs">${esc(i.summary)}</span>` : ''}</span><span class="small" style="flex:none">${i.s <= NOW ? `còn ${left(i.e).join(' ')}` : `${left(i.s).join(' ')} nữa`}</span></button>`;
  const runEv = evs.filter(i => i.s <= NOW), soonEv = evs.filter(i => i.s > NOW);
  const fl = D().floating.filter(f => f.game === k);
  const flRow = f => `<button class="evr" data-float="${esc(f.id)}"><span class="evd"><b>?</b></span><span class="grow"><span class="evt">${esc(f.title)}</span>${f.reward ? `<span class="small">Quà: ${esc(f.reward)}</span>` : ''}</span><span class="small" style="flex:none;max-width:9em;text-align:right">${esc(f.when)}</span></button>`;
  const flBlock = fl.length ? `<div class="small" style="margin:12px 0 6px">Chưa có ngày hoặc không có hạn (${fl.length})</div><div class="card evl">${fl.map(flRow).join('')}</div>` : '';
  let side = (evs.length || fl.length) ? `<section><h2 style="margin-bottom:8px">Sự kiện</h2>${runEv.length ? `<div class="small" style="margin:0 0 6px">Đang diễn ra (${runEv.length})</div><div class="card evl">${runEv.map(evRow).join('')}</div>` : ''}${soonEv.length ? `<div class="small" style="margin:12px 0 6px">Sắp tới (${soonEv.length})</div><div class="card evl">${soonEv.map(evRow).join('')}</div>` : ''}${flBlock}</section>` : '';
  if (bn.length) side += `<section><h2 style="margin-bottom:10px">Banner đang chạy</h2><div class="bgrid">${bn.map(bannerCard).join('')}</div></section>`;
  const gst = REDEEM_GAMES.includes(k) ? autoStamps(k) : '';
  if (gst) side += gst;
  if (codes.length) side += codeSection(codes.filter(c => !isUsed(c) && !isDead(c)), codes.filter(isUsed), codes.filter(isDead), 'Code còn hạn');
  const lastOk = P(hg.lastOk);
  const mainCol = h.slice(h.indexOf('<section class="hero"'));
  h = h.slice(0, h.indexOf('<section class="hero"'));
  h += `<div class="split"><div class="col">${mainCol}<section class="card" style="display:flex;flex-direction:column;gap:6px"><h2>Nguồn dữ liệu</h2><div class="health"><span class="hdot" style="background:${hg.status === 'error' ? '#D9534F' : ok ? '#3FAE6A' : '#E0A030'}"></span><span>${esc(hg.source || 'Chưa có nguồn')}${lastOk ? `, lấy lúc ${hm(lastOk)} ngày ${dd(lastOk)}` : ''}</span></div>${hg.note ? `<div class="small"${ok ? '' : ' style="color:var(--warn)"'}>${esc(hg.note)}</div>` : ''}</section></div><div class="col">${side}</div></div>`;
  return h;
}

// ---------- Offline ----------
function viewOffline() {
  const off = D().offline, p = D().prefs, prices = Array.isArray(off.prices) ? off.prices : [], can = !!token();
  const news = (Array.isArray(off.news) ? off.news : []).slice().sort((a,b) => (P(b.date) || 0) - (P(a.date) || 0)), sug = Array.isArray(off.suggestions) ? off.suggestions : [];
  const inWish = n => (p.wishlist || []).some(w => (w.name || '').toLowerCase() === String(n || '').toLowerCase());
  let h = `<div class="top"><div><h1>Game offline</h1><div class="sub">Giá Steam Việt Nam, tin tức và gợi ý</div></div></div>`;
  if (!can) h += `<div class="offline-note">Thêm GitHub token trong <a href="#settings" data-goto-token>Cài đặt</a> để sửa wishlist và game theo dõi ngay trên app.</div>`;
  h += `<section><h2 style="margin-bottom:10px">Wishlist</h2><div class="list">${(p.wishlist || []).map((w, k) => { const pr = prices.find(x => (x.name || '').toLowerCase() === (w.name || '').toLowerCase()) || {}, th = w.threshold ?? 30, hit = pr.discount >= th;
    return `<article class="card wish${hit ? ' hit' : ''}">${safeImg(pr.img) ? `<img class="wimg" src="${esc(safeImg(pr.img))}" alt="" loading="lazy">` : ''}<div class="row" style="align-items:flex-start"><div class="grow"><div style="font-weight:600">${esc(w.name)}</div><div class="small">${pr.price ? esc(pr.price) + (pr.discount > 0 && pr.original ? ` <s>${esc(pr.original)}</s>` : '') : 'Chưa có giá, sẽ cập nhật lần chạy tới'}</div>${hit ? `<div class="small" style="color:var(--ok);font-weight:600">Đang giảm từ ${th}% trở lên</div>` : ''}</div>${pr.discount > 0 ? `<span class="big">-${esc(pr.discount)}%</span>` : ''}</div>
    <div class="row" style="gap:8px;margin-top:8px;flex-wrap:wrap"><label class="small" for="th${k}">Báo khi giảm từ</label><select id="th${k}" data-th="${k}">${[10,20,30,40,50,60,70,80,90].map(v => `<option value="${v}" ${v === th ? 'selected' : ''}>${v}%</option>`).join('')}</select>${safeUrl(pr.url) ? `<a class="small" href="${esc(safeUrl(pr.url))}" target="_blank" rel="noopener" style="margin-left:auto">Mở Steam</a>` : ''}${can ? `<button class="btn soft" data-wrm="${k}" style="height:36px;font-size:13px${safeUrl(pr.url) ? '' : ';margin-left:auto'}">Bỏ</button>` : ''}${S.thWarn && S.thWarn.k === k ? `<div class="th-warn" role="status">${esc(S.thWarn.msg)} – <a href="#settings" data-goto-token>nhập ở cuối trang Cài đặt</a></div>` : ''}</div></article>`; }).join('') || '<div class="empty">Wishlist đang trống.</div>'}
  ${can ? `<form id="wadd" class="row" style="gap:8px"><label for="waddn" class="sr">Tên game trên Steam</label><input id="waddn" type="text" class="grow" placeholder="Thêm game Steam, ví dụ Hades II" autocomplete="off"><button class="btn ink" type="submit">Thêm</button></form><p class="small" style="margin:0">Giá của game mới thêm có sau lần cập nhật tiếp theo (05:17 sáng).</p>` : ''}</div></section>`;
  h += `<section><div class="sechead"><h2>Bảng tin</h2><span class="small">${esc((p.newsGames || []).join(', '))}</span></div>${can ? `<div class="chips" style="margin-bottom:10px">${(p.newsGames || []).map((n, k) => `<button class="chip" data-nrm="${k}" aria-label="Bỏ theo dõi ${esc(n)}">${esc(n)} ✕</button>`).join('')}<button class="chip" data-nadd>+ Thêm game</button></div>` : ''}${news.length ? `<div class="list">${news.map(n => { const t = TAGS[n.tag] || TAGS.news, d = P(n.date); return `<article class="card" style="display:flex;flex-direction:column;gap:5px"><div class="row" style="gap:8px"><span class="tag" style="background:${t[1]};color:${t[2]}">${t[0]}</span><span class="small">${esc(n.game || n.source || '')}${d ? ', ' + dd(d) : ''}</span></div><div style="font-weight:600;line-height:1.35">${esc(n.title)}</div>${n.summary ? `<div class="small clamp">${esc(n.summary)}</div>` : ''}${safeUrl(n.url) ? `<a href="${esc(safeUrl(n.url))}" target="_blank" rel="noopener" class="small" style="font-weight:600">Đọc bài gốc</a>` : ''}</article>`; }).join('')}</div>` : '<div class="empty">Chưa có tin nào.</div>'}</section>`;
  if (sug.length) h += `<section><div class="sechead"><h2>Gợi ý tuần này</h2><span class="small">Theo gu: ${esc(p.taste || '')}</span></div><div class="list">${sug.map((s, k) => `<article class="card wish">${safeImg(s.img) ? `<img class="wimg" src="${esc(safeImg(s.img))}" alt="" loading="lazy">` : ''}<div class="row" style="justify-content:space-between;align-items:flex-start"><span style="font-weight:600">${esc(s.name)}</span><span class="small" style="text-align:right;max-width:45%">${esc(s.price || '')}${s.discount > 0 ? ` (-${esc(s.discount)}%)` : ''}</span></div><div class="small">${esc(s.why)}</div><div class="row" style="gap:8px;margin-top:6px">${safeUrl(s.url) ? `<a class="small" href="${esc(safeUrl(s.url))}" target="_blank" rel="noopener">Mở Steam</a>` : ''}${can ? `<button class="btn soft" data-wsug="${k}" style="height:36px;font-size:13px;margin-left:auto" ${inWish(s.name) ? 'disabled' : ''}>${inWish(s.name) ? 'Đã có trong wishlist' : 'Thêm vào wishlist'}</button>` : ''}</div></article>`).join('')}</div></section>`;
  return h;
}

// ---------- cài đặt: đồng bộ data/prefs.json qua GitHub ----------
const GH = {repo:'asteracynth/gacha-hub', path:'data/prefs.json', branch:'main'};
const TK = 'gacha-radar-token';
const token = () => { try { return localStorage.getItem(TK) || ''; } catch (e) { return ''; } };
const b64 = s => btoa(String.fromCharCode(...new TextEncoder().encode(s)));
const unb64 = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
async function ghPrefs(change) { return ghJson(GH.path, change); }
async function ghJson(path, change) {
  const url = `https://api.github.com/repos/${GH.repo}/contents/${path}`, headers = {Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json'};
  for (let k = 0; k < 2; k++) {
    const cur = await fetch(`${url}?ref=${GH.branch}`, {headers, cache:'no-store'});
    if (!cur.ok) throw new Error(cur.status === 401 ? 'token không hợp lệ' : cur.status === 404 ? 'token không có quyền với repo' : 'GitHub ' + cur.status);
    const j = await cur.json(), prefs = JSON.parse(unb64(j.content));
    change(prefs);
    const put = await fetch(url, {method:'PUT', headers, body: JSON.stringify({message: 'Cập nhật cài đặt từ app', content:b64(JSON.stringify(prefs, null, 1) + '\n'), sha:j.sha, branch:GH.branch})});
    if (put.ok) return prefs;
    if (put.status !== 409) throw new Error(put.status === 403 ? 'token chỉ có quyền đọc' : 'GitHub ' + put.status);
  }
  throw new Error('cài đặt vừa đổi ở nơi khác, thử lại');
}
// local change first so the screen answers at once, then the repository
function changePrefs(change, okMsg) {
  change(D().prefs); render();
  if (!token()) return Promise.resolve({ok:false});
  S.sync = 'Đang lưu…'; render();
  return ghPrefs(change).then(p => { S.D.prefs = Object.assign({starred:[], wishlist:[], newsGames:[], crawl:{}}, p); S.sync = okMsg || 'Đã lưu, máy khác thấy sau khoảng 1 phút'; render(); return {ok:true, prefs:p}; })
    .catch(e => { S.sync = 'Chưa lưu được: ' + e.message; render(); return {ok:false, error:e.message}; });
}
const CRAWL_OPTS = [['off','Tắt'], ['12','12 giờ'], ['24','Hằng ngày'], ['72','3 ngày'], ['168','Hằng tuần']];
const CRAWL_LIST = [...Object.entries(G).map(([k, g]) => [k, g.n, g.c]), ['steam', 'Steam (Offline)', '#66C0F4']];
const crawlVal = k => {
  const c = (D()?.prefs?.crawl || {})[k];
  if (c && c.enabled === false) return 'off';
  return [12, 24, 72, 168].includes(c?.everyHours) ? String(c.everyHours) : '24';
};
const lastCrawlOf = k => k === 'steam' ? P(D()?.steamHealth?.lastRun || D()?.offline?.updatedAt) : P(D()?.health?.[k]?.lastRun || D()?.health?.[k]?.lastOk);
function focusToken() {
  const sec = document.getElementById('tok-sec'), inp = document.getElementById('tok');
  if (sec) {
    sec.scrollIntoView({behavior:'smooth', block:'center'});
    sec.classList.remove('tok-hi');
    void sec.offsetWidth;
    sec.classList.add('tok-hi');
    clearTimeout(focusToken._t);
    focusToken._t = setTimeout(() => sec.classList.remove('tok-hi'), 2600);
  }
  if (inp) inp.focus({preventScroll:true});
}
function leaveSettings() {
  if (S.canBack) { S.canBack = false; history.back(); }
  else location.hash = '#' + (S.prevTab || 'today');
}
function viewSettings() {
  const t = token(), showU = L.showUnofficial !== false;
  const rows = CRAWL_LIST.map(([k, name, col]) => {
    const val = crawlVal(k), last = lastCrawlOf(k), cm = S.crawlMsg && S.crawlMsg.key === k ? S.crawlMsg : null;
    return `<div class="crow"><div class="crow-info"><span class="crow-name"><span class="dot" style="background:${col}"></span>${esc(name)}</span>${last ? `<span class="small">Lần cào gần nhất: ${hm(last)} ${dd(last)}</span>` : '<span class="small">Chưa có lịch sử cào</span>'}</div><select data-crawl="${k}" aria-label="Lịch cập nhật ${esc(name)}">${CRAWL_OPTS.map(([v, lab]) => `<option value="${v}"${val === v ? ' selected' : ''}>${lab}</option>`).join('')}</select>${cm ? `<div class="crow-msg ${cm.warn ? 'warn' : cm.ok ? 'ok' : 'small'}" role="status">${esc(cm.text)}</div>` : ''}</div>`;
  }).join('');
  return `<div class="top"><div class="row" style="gap:10px;align-items:flex-start"><button type="button" class="back-btn" data-back aria-label="Quay lại"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 18l-6-6 6-6"/></svg></button><div><h1>Cài đặt</h1><div class="sub">Hiển thị, lịch cập nhật và đồng bộ GitHub</div></div></div></div>
  <div class="set-wrap">
    <section class="card set-sec">
      <h2>Hiển thị</h2>
      <div class="set-row">
        <div class="grow"><div style="font-weight:600">Hiện tin unofficial</div><div class="small">Hiện nhân vật sắp ra từ nguồn leak, datamine và wiki cộng đồng trong tab Nhân vật. Lưu trên máy này.</div></div>
        <button type="button" class="sw" role="switch" aria-checked="${showU}" aria-label="Hiện tin unofficial" data-unofficial></button>
      </div>
    </section>
    <section class="card set-sec">
      <h2>Lịch cập nhật từng game</h2>
      <p class="small" style="margin:0">Chọn tần suất cào dữ liệu cho từng game, hoặc tắt để giữ nguyên dữ liệu cũ.</p>
      <div class="csched">${rows}</div>
    </section>
    <section class="card set-sec tok-sec" id="tok-sec">
      <h2>GitHub token</h2>
      <p class="small" style="margin:0">Để sửa wishlist, lịch cập nhật, ngưỡng giảm giá, game theo dõi và nhân vật đang chờ ngay trên app, app cần một GitHub token chỉ có quyền với repo này. Token chỉ lưu trên máy này.</p>
      <ol class="small" style="margin:0;padding-left:18px"><li>Mở GitHub → Settings → Developer settings → Fine-grained tokens → Generate new token.</li><li>Repository access: chỉ chọn <b>asteracynth/gacha-hub</b>. Permissions → Contents: <b>Read and write</b> (thêm <b>Actions: Read and write</b> nếu muốn dùng nút Nhập code ngay).</li><li>Dán token vào ô dưới.</li></ol>
      <label class="f" for="tok">GitHub token<input id="tok" class="tok-in" type="password" autocomplete="off" placeholder="github_pat_…" value="${esc(t)}"></label>
      <div class="row" style="gap:8px"><button class="btn ink" data-toksave>Lưu và kiểm tra</button>${t ? '<button class="btn soft" data-tokclear>Xoá token</button>' : ''}</div>
      <div class="small" id="tokmsg" role="status">${esc(S.tokMsg || (t ? 'Đã có token trên máy này.' : 'Chưa có token.'))}</div>
    </section>
  </div>`;
}
async function checkToken(t) {
  const r = await fetch(`https://api.github.com/repos/${GH.repo}`, {headers:{Authorization:`Bearer ${t}`, Accept:'application/vnd.github+json'}});
  if (!r.ok) throw new Error(r.status === 401 ? 'token không hợp lệ' : 'không truy cập được repo');
  const j = await r.json();
  if (!j.permissions || !j.permissions.push) throw new Error('token chưa có quyền ghi (Contents: Read and write)');
}

// the run is followed on GitHub: sent, running, done; then the result is read back and shown
const progress = (n, msg) => { const el = document.getElementById('rdprog'); if (el) el.innerHTML = ['Đã gửi lệnh', 'Đang chạy', 'Xong'].map((t, k) => `<i class="${k < n ? 'on' : ''}"></i><span${k === n - 1 ? ' style="font-weight:600"' : ''}>${t}</span>`).join('') + (msg ? `<div class="small" style="flex-basis:100%">${esc(msg)}</div>` : ''); };
const ghApi = (path, opt = {}) => fetch(`https://api.github.com/repos/${GH.repo}/${path}`, Object.assign({headers: {Authorization: `Bearer ${token()}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json'}, cache: 'no-store'}, opt));
async function dispatchRedeem(games, code, runDaily) {
  const msg = document.getElementById('rdmsg'), btns = document.querySelectorAll('[data-redeem-run],[data-redeem-one]');
  const say = t => { if (msg) msg.textContent = t; };
  say(''); btns.forEach(b => { b.disabled = true; });
  const t0 = Date.now() - 15000;
  try {
    const r = await ghApi('actions/workflows/redeem.yml/dispatches', {method: 'POST', body: JSON.stringify({ref: GH.branch, inputs: {games, code: code || '', run_daily: String(!!runDaily)}})});
    if (!(r.status === 204 || r.ok)) throw new Error(r.status === 403 || r.status === 401 ? 'token chưa có quyền Actions: Read and write' : r.status === 404 ? 'chưa có workflow redeem.yml trên nhánh main' : 'GitHub ' + r.status);
    progress(1);
    for (let k = 0; k < 50; k++) { // up to about 5 minutes
      await new Promise(res => setTimeout(res, 6000));
      if (!document.getElementById('rdprog')) return; // the sheet was closed
      const j = await (await ghApi('actions/workflows/redeem.yml/runs?event=workflow_dispatch&per_page=3')).json();
      const run = (j.workflow_runs || []).find(x => +new Date(x.created_at) >= t0);
      if (!run) continue;
      if (run.status !== 'completed') { progress(2); continue; }
      if (run.conclusion !== 'success') { progress(2, 'Lần chạy báo lỗi. Mở tab Actions của repo để xem chi tiết.'); return; }
      const f = await (await ghApi(`contents/data/redeemed.json?ref=${GH.branch}`)).json();
      try { S.D.redeemed = JSON.parse(unb64(String(f.content || ''))); S.D.codes = mergeDisplayCodes(S.D.feedCodes, S.D.redeemed.discoveredCodes); render(); } catch (e) {}
      progress(3, 'Đã cập nhật kết quả.');
      return;
    }
    progress(2, 'Quá lâu chưa xong. Kết quả sẽ tự cập nhật trong lần mở app sau.');
  } catch (e) { say('Không gửi được: ' + e.message + '.'); }
  finally { btns.forEach(b => { b.disabled = false; }); }
}
function openRedeemSheet() {
  const def = REDEEM_GAMES.includes(S.game) ? S.game : (REDEEM_GAMES.includes(L.gamePage) ? L.gamePage : 'pp');
  openSheet(`<h2>Nhập code và điểm danh</h2>
  <p class="small" style="margin:0">Máy chủ sẽ tự nhập code mới và điểm danh giúp bạn, thường xong sau 1 đến 2 phút.</p>
  <button class="btn teal" data-redeem-run>Chạy cho cả 4 game</button>
  <div class="prog" id="rdprog" aria-live="polite"></div>
  <div style="border-top:1px solid var(--line);margin:4px 0"></div>
  <label class="f" for="rdg">Nhập riêng một code<select id="rdg"><option value="pp"${def==='pp'?' selected':''}>Petit Planet</option><option value="gi"${def==='gi'?' selected':''}>Genshin Impact</option><option value="zzz"${def==='zzz'?' selected':''}>ZZZ</option><option value="hsr"${def==='hsr'?' selected':''}>Honkai: Star Rail</option></select></label>
  <div class="row" style="gap:8px"><input id="rdc" type="text" class="grow" placeholder="Ví dụ PTPL1204" autocomplete="off" autocapitalize="characters" style="text-transform:uppercase"><button class="btn ink" data-redeem-one>Nhập code</button></div>
  <div class="small" id="rdmsg" role="status"></div>`);
}
// ---------- sheets ----------
function openSheet(html) {
  document.getElementById('sheet').innerHTML = html + `<button class="btn ink" data-close style="align-self:flex-end">Đóng</button>`;
  const d = document.getElementById('dlg'); if (d.open) return;
  try { d.showModal(); } catch (e) { d.setAttribute('open', ''); }
}
function openItem(id) {
  const i = D().items.find(x => x.id === id); if (!i) return; const g = gm(i.game), nm = (i.featured || []).length ? i.featured.join(' & ') : i.title;
  openSheet(`<div class="row" style="gap:8px"><span class="tag" style="background:${g.c};color:#1E1B3A">${esc(g.n)}</span><span class="small">${esc(i.kind === 'banner' ? BT[i.bannerType] || 'Banner' : KIND[i.kind])}</span></div>${safeImg(i.img) && !String(i.imgSrc || '').includes('nocookie') ? `<img class="sart" src="${esc(safeImg(i.img))}" alt="" loading="lazy">` : i.kind === 'banner' && (i.featured || []).length ? por(i.game, nm, '100%', 180) : ''}<h2>${esc(nm)}</h2>${nm !== i.title ? `<div class="small">${esc(i.title)}</div>` : ''}${i.titleBy && i.titleEn && i.titleEn !== i.title ? `<div class="small">${esc(i.titleEn)}</div>` : ''}${i.predicted ? `<div class="small" style="color:var(--warn)">${i.kind === 'banner' ? 'Ngày là dự kiến, chờ thông báo trong game.' : 'Dự kiến theo chu kỳ của game, chưa có thông báo chính thức.'}</div>` : ''}<div>${WD[vw(i.s)]} ${dd(i.s)} ${hm(i.s)} đến ${dd(i.e)} ${hm(i.e)} (giờ VN)</div>${i.weapon ? `<div>${i.bannerType === 'lightcone' ? 'Nón ánh sáng' : 'Vũ khí'}: ${esc(i.weapon)}</div>` : ''}${(i.fourStar || []).length ? `<div>4★: ${esc(i.fourStar.join(', '))}</div>` : ''}${i.summary && i.kind !== 'endgame' ? `<p class="sum">${esc(i.summary)}</p>` : ''}${i.reward ? `<div>Quà: ${esc(i.reward)}</div>` : ''}${i.recur ? `<div class="small">${esc(i.recur)}</div>` : ''}${i.note ? `<div class="small">${esc(i.note)}</div>` : ''}<div class="small">Nguồn: ${esc(SRC[i.src] || i.src || 'chưa rõ')}</div>${safeUrl(i.url) ? `<a href="${esc(safeUrl(i.url))}" target="_blank" rel="noopener" style="font-weight:600">${/act\.hoyoverse|webstatic\.hoyoverse/.test(i.url) ? 'Mở trang sự kiện web' : 'Đọc thông báo gốc'}</a>` : ''}${i.notice ? `<details class="notice"><summary>Thông báo gốc trong game</summary><div>${esc(i.notice)}</div></details>` : ''}`);
}
function openFloat(id) {
  const f = D().floating.find(x => x.id === id); if (!f) return; const g = gm(f.game);
  openSheet(`<div class="row" style="gap:8px"><span class="tag" style="background:${g.c};color:#1E1B3A">${esc(g.n)}</span><span class="small">sự kiện</span></div><h2>${esc(f.title)}</h2><div class="small">${esc(f.when)}</div>${f.reward ? `<div>Quà: ${esc(f.reward)}</div>` : ''}<div class="small">Nguồn: nguồn cộng đồng (gameta.gg), chưa có thông báo chính thức.</div>${safeUrl(f.url) ? `<a href="${esc(safeUrl(f.url))}" target="_blank" rel="noopener" style="font-weight:600">Xem chi tiết trên gameta.gg</a>` : ''}`);
}
function planBox(u) {
  const r = plan(u), f = v => (Math.round(v * 10) / 10).toLocaleString('vi-VN');
  return `<div class="card" style="background:var(--bg)"><div class="kv"><span>Hiện có</span><b>${f(r.have)}</b>${r.parts.map(([n,v]) => `<span>${esc(n)}</span><b>+${f(v)}</b>`).join('')}</div><div class="row" style="justify-content:space-between;border-top:1px solid var(--line);margin-top:8px;padding-top:8px"><span>Ngày ${dd(u.d)} có khoảng</span><span class="num" style="font-size:30px;line-height:1">${r.total} lượt</span></div><div class="small">${r.total >= 180 ? 'Đủ chắc chắn có nhân vật (180 lượt).' : r.total >= 90 ? `Đủ mốc 90 lượt. Cần thêm ${180 - r.total} để chắc chắn có.` : `Cần thêm ${90 - r.total} lượt để tới mốc 90.`}</div></div>`;
}
function openPlan(id) {
  const u = D().upcoming.find(x => x.id === id); if (!u) return; const g = gm(u.game), inc = D().income.games[u.game], sp = spend(u.game);
  const meta = upcomingMeta(u), sn = upcomingSrcName(u), su = upcomingSrcUrl(u), fs = P(u.firstSeen);
  const srcs = Array.isArray(u.sources) ? u.sources.filter(Boolean) : [];
  const srcListTxt = srcs.length > 1 ? ` (${srcs.length} nguồn: ${esc(srcs.join(', '))})` : '';
  const whenTxt = u.when || (u.version ? 'Phiên bản ' + u.version : '');
  const unoffWarn = isUnofficial(u) ? `<div class="unoff-warn">Tin unofficial (chưa xác nhận chính thức) — thông tin và lịch ra mắt có thể thay đổi.</div>` : '';
  const srcLine = sn || su || fs ? `<div class="small plan-src">${sn ? `Nguồn: ${su ? `<a href="${esc(su)}" target="_blank" rel="noopener">${esc(sn)} ↗</a>` : esc(sn)}${srcListTxt}` : (su ? `<a href="${esc(su)}" target="_blank" rel="noopener">Xem nguồn ↗</a>${srcListTxt}` : '')}${fs ? `${sn || su ? ' · ' : ''}Thấy lần đầu ${dd(fs)}` : ''}</div>` : '';
  openSheet(`<div class="row">${por(u.game, u.name, 72, 86, u.img, u.face)}<div class="grow"><div class="row" style="gap:5px;flex-wrap:wrap;margin-bottom:4px">${upcomingTags(u)}</div><h2>${esc(u.name)}</h2>${upcomingAka(u)}<div class="small">${esc(g.n)}${whenTxt ? ', ' + esc(whenTxt) : ''}${u.d ? ', từ ' + dd(u.d) : ''}</div>${meta ? `<div class="small">${esc(meta)}</div>` : ''}</div></div>${unoffWarn}${u.note ? `<div class="small">${esc(u.note)}</div>` : ''}${srcLine}${inc && u.d ? `<label class="f" for="pl">Lượt quay hiện có (${esc(inc.currency)} chia 160, cộng vé quay)<input id="pl" type="number" min="0" inputmode="numeric" value="${pullsOf(u)}" data-pulls="${esc(u.id)}"></label><div class="daily"><button class="dchk" data-spend="${u.game}:card:${esc(u.id)}" aria-pressed="${sp.card}"><span class="box" style="border-color:${g.c}">${sp.card ? tick : ''}</span><span>Có thẻ tháng<br><span class="small">${esc(inc.card[0])}</span></span></button><button class="dchk" data-spend="${u.game}:bp:${esc(u.id)}" aria-pressed="${sp.bp}"><span class="box" style="border-color:${g.c}">${sp.bp ? tick : ''}</span><span>Có battle pass<br><span class="small">${esc(inc.bp[0])}</span></span></button></div><div id="plb">${planBox(u)}</div><div class="small">Thu nhập đang là số ước tính. Quà event đã đánh dấu nhận không được cộng.</div>` : '<div class="small">Chưa có ngày ra hoặc game này không tính theo lượt quay.</div>'}<button class="btn soft" data-star="${esc(u.id)}">${isStar(u) ? 'Bỏ theo dõi' : 'Theo dõi'}</button>`);
}

// ---------- render + events ----------
function status() {
  if (S.err) return `<p class="status">${esc(S.err)} <button data-reload>Thử lại</button></p>`;
  const up = D().updatedAt;
  return `${S.sync ? `<p class="status" role="status" style="color:var(--ink);font-weight:600">${esc(S.sync)}</p>` : ''}<p class="status">${navigator.onLine === false ? 'Đang offline, hiển thị dữ liệu đã lưu. ' : ''}${up ? `Dữ liệu cập nhật lúc ${hm(up)} ngày ${dd(up)}` : ''}</p>`;
}
function render() {
  NOW = new Date();
  const v = ['today','calendar','chars','games','offline','settings'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'today';
  if (v !== 'settings') S.prevTab = v;
  document.querySelectorAll('nav.tabs a').forEach(a => a.dataset.v === v ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current'));
  const sb = document.querySelector('[data-settings]');
  if (sb) { if (v === 'settings') sb.setAttribute('aria-current', 'page'); else sb.removeAttribute('aria-current'); }
  const app = document.getElementById('app');
  if (!S.D) { app.innerHTML = S.err ? `<div class="top"><h1>Gacha Radar</h1></div><div class="empty">${esc(S.err)} Kiểm tra kết nối mạng rồi thử lại.</div><button class="btn ink" data-reload>Thử lại</button>` : app.innerHTML; return; }
  const gw = document.getElementById('gw'), sx = gw ? gw.scrollLeft : null;
  app.innerHTML = ({today:viewToday, calendar:viewCalendar, chars:viewChars, games:viewGames, offline:viewOffline, settings:viewSettings})[v]() + status();
  if (v === 'settings' && S.focusTok) { S.focusTok = false; setTimeout(focusToken, 50); }
  const ng = document.getElementById('gw'), th = document.getElementById('th');
  if (ng) {
    const bars = [...ng.querySelectorAll('.gbar[data-x]')].filter(el => el.firstElementChild);
    const sync = () => {
      const sl = ng.scrollLeft;
      if (th) th.style.transform = `translateX(${-sl}px)`;
      // long bars: keep their name in view while scrolling sideways
      for (const el of bars) { const gl = el.firstElementChild, shift = Math.max(0, Math.min(sl - +el.dataset.x, +el.dataset.w - gl.offsetWidth - 10)); gl.style.transform = shift ? `translateX(${shift}px)` : ''; }
    };
    ng.addEventListener('scroll', sync, {passive:true});
    ng.scrollLeft = sx ?? 0; sync();
  }
}
document.addEventListener('click', e => {
  if (e.target.closest('a[href="#settings"]') && location.hash !== '#settings') S.canBack = true;
  if (e.target.closest('[data-goto-token]')) {
    S.focusTok = true;
    if (location.hash === '#settings') { e.preventDefault(); focusToken(); }
    return;
  }
  const t = e.target.closest('button'); if (!t) return; const ds = t.dataset;
  if (ds.close !== undefined) { document.getElementById('dlg').close(); return; }
  if (ds.reload !== undefined) { S.err = null; loadData(); return; }
  if (ds.game) { S.game = ds.game; S.newsGame = null; S.newsLimit = 6; }
  else if (ds.ngame) { S.newsGame = ds.ngame; S.newsLimit = 6; }
  else if (ds.newsMore !== undefined) { S.newsLimit += 6; }
  else if (ds.ctab) S.charTab = ds.ctab;
  else if (ds.unofficial !== undefined) L.showUnofficial = L.showUnofficial === false;
  else if (ds.gp) L.gamePage = ds.gp;
  else if (ds.claim) L.claimed = tog(L.claimed, ds.claim);
  else if (ds.used) L.used = tog(L.used, ds.used);
  else if (ds.star) {
    const u = D().upcoming.find(x => x.id === ds.star), on = u && isStar(u);
    const uIds = u ? idsOf(u) : [ds.star], uNames = u ? namesOfU(u) : [];
    L.starred = on ? L.starred.filter(x => !uIds.includes(x)) : [...new Set([...L.starred, ds.star])];
    // with a token the list lives in data/prefs.json, shared by every device and the crawler
    if (u && token()) changePrefs(p => { p.starred = on ? (p.starred || []).filter(n => !uNames.includes(n)) : [...new Set([...(p.starred || []), u.name])]; }, on ? 'Đã bỏ theo dõi' : 'Đã theo dõi, đồng bộ mọi máy');
    else if (u && on) D().prefs.starred = (D().prefs.starred || []).filter(n => !uNames.includes(n));
    if (document.getElementById('dlg').open) document.getElementById('dlg').close();
  }
  else if (ds.settings !== undefined) { if (location.hash === '#settings') leaveSettings(); else { S.canBack = true; location.hash = '#settings'; } return; }
  else if (ds.back !== undefined) { leaveSettings(); return; }
  else if (ds.redeemOpen !== undefined) { openRedeemSheet(); return; }
  else if (ds.float !== undefined) { openFloat(ds.float); return; }
  else if (ds.redeemRun !== undefined) { dispatchRedeem('pp,gi,zzz,hsr', '', true); return; }
  else if (ds.redeemOne !== undefined) { const g = document.getElementById('rdg').value, c = document.getElementById('rdc').value.trim().toUpperCase(); if (!c) { document.getElementById('rdmsg').textContent = 'Nhập mã code trước.'; return; } dispatchRedeem(g, c, false); return; }
  else if (ds.toksave !== undefined) { const t = document.getElementById('tok').value.trim(), m = document.getElementById('tokmsg'); if (m) m.textContent = 'Đang kiểm tra…'; checkToken(t).then(() => { try { localStorage.setItem(TK, t); } catch (e) {} S.tokMsg = 'Token dùng được. Đã lưu trên máy này.'; S.crawlMsg = null; S.thWarn = null; render(); }).catch(e => { S.tokMsg = 'Không dùng được: ' + e.message; if (m) m.textContent = S.tokMsg; }); return; }
  else if (ds.tokclear !== undefined) { try { localStorage.removeItem(TK); } catch (e) {} S.tokMsg = 'Đã xoá token.'; S.crawlMsg = null; S.thWarn = null; render(); return; }
  else if (ds.wrm !== undefined) { const w = (D().prefs.wishlist || [])[+ds.wrm]; if (w) changePrefs(p => { p.wishlist = (p.wishlist || []).filter(x => x.name !== w.name); }, `Đã bỏ ${w.name} khỏi wishlist`); return; }
  else if (ds.wsug !== undefined) { const g = (D().offline.suggestions || [])[+ds.wsug]; if (g) changePrefs(p => { if (!(p.wishlist || []).some(x => x.name.toLowerCase() === g.name.toLowerCase())) p.wishlist = [...(p.wishlist || []), {name:g.name, threshold:30}]; }, `Đã thêm ${g.name} vào wishlist`); return; }
  else if (ds.nrm !== undefined) { const n = (D().prefs.newsGames || [])[+ds.nrm]; if (n) changePrefs(p => { p.newsGames = (p.newsGames || []).filter(x => x !== n); }, `Đã bỏ theo dõi tin ${n}`); return; }
  else if (ds.nadd !== undefined) { openSheet(`<h2>Theo dõi tin game</h2><label class="f" for="nadd">Tên game trên Steam<input id="nadd" type="text" autocomplete="off" placeholder="Ví dụ Hollow Knight: Silksong" style="height:44px;border-radius:12px;border:1px solid var(--line);background:var(--bg);padding:0 12px;font-size:16px"></label><button class="btn ink" data-naddok>Theo dõi</button>`); return; }
  else if (ds.naddok !== undefined) { const v = document.getElementById('nadd').value.trim(); if (v) changePrefs(p => { if (!(p.newsGames || []).includes(v)) p.newsGames = [...(p.newsGames || []), v]; }, `Đã theo dõi tin ${v}`); document.getElementById('dlg').close(); return; }
  else if (ds.item) { openItem(ds.item); return; }
  else if (ds.plan) { openPlan(ds.plan); return; }
  else if (ds.spend) { const [g,k,uid] = ds.spend.split(':'); L.spend = Object.assign({}, L.spend, {[g]: Object.assign(spend(g), {[k]: !spend(g)[k]})}); save(); openPlan(uid); return; }
  else if (ds.copy) { Promise.resolve().then(() => navigator.clipboard.writeText(ds.copy)).then(() => { t.textContent = 'Đã copy'; }).catch(() => { t.textContent = 'Giữ vào code để copy'; }); return; }
  else return;
  save(); render();
});
document.addEventListener('change', e => {
  const cr = e.target.dataset.crawl;
  if (cr) {
    const v = e.target.value, info = CRAWL_LIST.find(([k]) => k === cr), name = info ? info[1] : cr, lab = (CRAWL_OPTS.find(([x]) => x === v) || [])[1] || v;
    if (!token()) {
      e.target.value = crawlVal(cr);
      S.crawlMsg = {key: cr, text: 'Cần GitHub token để lưu – nhập ở cuối trang Cài đặt', warn: true};
      render();
      focusToken();
      return;
    }
    S.crawlMsg = {key: cr, text: 'Đang lưu…'};
    changePrefs(p => {
      p.crawl = Object.assign({}, p.crawl);
      const prevH = [12, 24, 72, 168].includes(p.crawl[cr]?.everyHours) ? p.crawl[cr].everyHours : 24;
      p.crawl[cr] = v === 'off' ? {enabled:false, everyHours:prevH} : {enabled:true, everyHours:+v};
    }, `Đã đổi lịch ${name}: ${lab}`).then(r => {
      S.crawlMsg = r.ok ? {key: cr, text: 'Đã lưu', ok: true} : {key: cr, text: r.error ? 'Chưa lưu được: ' + r.error : 'Chưa lưu được', warn: true};
      render();
    });
    return;
  }
  const k = e.target.dataset.th; if (k === undefined) return;
  const w = (D().prefs.wishlist || [])[+k], v = +e.target.value;
  if (!token()) {
    e.target.value = String(w ? (w.threshold ?? 30) : 30);
    S.thWarn = {k: +k, msg: 'Cần GitHub token để lưu'};
    render();
    return;
  }
  S.thWarn = null;
  if (w) changePrefs(p => { (p.wishlist || []).forEach(x => { if (x.name === w.name) x.threshold = v; }); }, `Báo ${w.name} khi giảm từ ${v}%`);
});
document.addEventListener('submit', e => { if (e.target.id !== 'wadd') return; e.preventDefault(); const v = document.getElementById('waddn').value.trim(); if (v) changePrefs(p => { if (!(p.wishlist || []).some(x => x.name.toLowerCase() === v.toLowerCase())) p.wishlist = [...(p.wishlist || []), {name:v, threshold:30}]; }, `Đã thêm ${v}, giá có sau lần cập nhật tiếp theo`); });
document.addEventListener('input', e => { const id = e.target.dataset.pulls; if (!id) return; L.pulls[id] = Math.max(0, +e.target.value || 0); save(); const u = D().upcoming.find(x => x.id === id), r = document.getElementById('plb'); if (u && r) r.innerHTML = planBox(u); });
document.getElementById('dlg').addEventListener('close', render);
window.addEventListener('hashchange', () => { S.crawlMsg = null; S.thWarn = null; if (location.hash !== '#settings') { S.tokMsg = null; S.canBack = false; } render(); if (!S.focusTok) window.scrollTo(0, 0); });
window.addEventListener('online', loadData);
window.addEventListener('offline', render);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && S.D) render(); });
setInterval(() => { const a = document.activeElement; if (!document.getElementById('dlg').open && !(a && /^(INPUT|SELECT|TEXTAREA)$/.test(a.tagName))) render(); }, 60000);
// daily reset countdown, every second, without redrawing the page
setInterval(() => { const c = document.getElementById('rclock'); if (c) { NOW = new Date(); c.textContent = clock(nextReset() - NOW); } }, 1000);
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
loadData();
}
