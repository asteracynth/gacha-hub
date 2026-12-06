// In-game announcement API (Genshin, ZZZ). Gives version, banner and event announcements with
// banner art. The list's start_time is when the notice appears, not when the event opens, so the
// real start comes from the "Duration" text in the content. Times are server time (UTC+8).
import { http, htmlToText, parseServer, findRange, isoVN, uniq } from '../lib/util.mjs';

const API = {
  gi: { base: 'https://sg-hk4e-api.hoyoverse.com/common/hk4e_global/announcement/api/', q: 'game=hk4e&game_biz=hk4e_global&lang=en&bundle_id=hk4e_global&platform=pc&region=os_asia&level=60&uid=800000000', maint: 5 },
  zzz: { base: 'https://sg-announcement-static.hoyoverse.com/common/nap_global/announcement/api/', q: 'game=nap&game_biz=nap_global&lang=en&bundle_id=nap_global&platform=pc&region=prod_gf_sg&level=60&uid=1300000000', maint: 5 }
};
const PATCH_DAYS = 42;
const SKIP = /survey|phishing|fair use|community|top-up center|known issues|compensation|gameplay rules|what's new|new content overview|social media|faq|renaming|notice|daily check-in|new stock|store|city fund|recommended devices|resolution regarding/i;
const ELEM = 'Pyro|Hydro|Anemo|Electro|Dendro|Cryo|Geo';
const CUR = /(Primogems?|Polychromes?|Intertwined Fates?|Encrypted Master Tapes?|Master Tapes?)\s*[×x]\s*([\d,]+)/gi;

function rewardOf(text) {
  const hits = [...text.matchAll(CUR)].map(m => `${m[1].replace(/s$/, '').replace(/Fate$/, 'Fate').trim()} ×${m[2].replace(/,/g, '')}`);
  return uniq(hits).slice(0, 3).join(', ');
}
const clean = s => htmlToText(s).replace(/\s+/g, ' ').trim();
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

export async function crawlAnn(game) {
  const cfg = API[game];
  const [list, content] = await Promise.all([http(`${cfg.base}getAnnList?${cfg.q}`), http(`${cfg.base}getAnnContent?${cfg.q}`)]);
  if (list.retcode !== 0 || content.retcode !== 0) throw new Error(`retcode ${list.retcode}/${content.retcode}`);
  const body = Object.fromEntries([...(content.data?.list || []), ...(content.data?.pic_list || [])].map(c => [c.ann_id, c]));
  const anns = [
    ...(list.data?.list || []).flatMap(g => (g.list || []).map(a => ({ ...a, group: g.type_label }))),
    ...(list.data?.pic_list || []).flatMap(p => (p.type_list || []).flatMap(t => (t.list || []).map(a => ({ ...a, group: 'pic' }))))
  ];
  const tz = Number.isFinite(+list.data?.timezone) ? +list.data.timezone : 8;
  const listTime = v => parseServer(v, tz);
  const now = Date.now(), items = [], articles = [];
  let patch = null;

  // version first: every "after the update" start depends on it
  for (const a of anns) {
    const title = clean(a.title), text = htmlToText(body[a.ann_id]?.content);
    const v = title.match(/"([^"]+)" Version (\d+\.\d+) Update Details/i) || title.match(/Version (\d+\.\d+)(?: "([^"]+)")? Update (?:Details|Announcement)/i);
    if (!v) continue;
    const ver = /^\d/.test(v[1]) ? v[1] : v[2], name = /^\d/.test(v[1]) ? v[2] : v[1];
    const startTxt = text.match(/Update Start Time\]?\s*\n?\s*(\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2})/), endTxt = text.match(/ending on (\d{4}\/\d{1,2}\/\d{1,2} \d{1,2}:\d{2})/);
    let end = endTxt ? parseServer(endTxt[1]) : listTime(a.end_time);
    const start = startTxt ? parseServer(startTxt[1]) : new Date(+end - PATCH_DAYS * 864e5);
    if (startTxt && !endTxt) end = new Date(+start + PATCH_DAYS * 864e5);
    patch = { ver, start, end };
    items.push({ id: `${game}-v${ver}`, game, kind: 'patch', title: `Phiên bản ${ver}${name ? ` "${name}"` : ''}`, start: isoVN(start), end: isoVN(end), src: 'official', img: a.banner || body[a.ann_id]?.banner || '', version: ver });
  }
  // ZZZ: one notice lists every Signal Search channel of the version with a shared period
  const zzzChannels = (a, text, title) => {
    const r = findRange(text);
    const end = r?.end || listTime(a.end_time), start = r?.start || afterUpdate(r?.afterVersion) || listTime(a.start_time);
    if (!start || !end || !(start < end)) return [];
    const out = [], parts = text.split(/"([^"]+)" Signal Search Details/);
    for (let k = 1; k < parts.length; k += 2) {
      const name = parts[k], body = parts[k + 1] || '';
      const m = body.match(/S-Rank (Agent|W-Engine) ([A-Z][\w' .:-]+?) \(/);
      if (!m) continue;
      const agent = m[1] === 'Agent';
      out.push({ id: `zzz-ann-${a.ann_id}-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`, game: 'zzz', kind: 'banner', bannerType: agent ? 'character' : 'weapon', title: name, featured: agent ? [m[2].trim()] : [], weapon: agent ? undefined : m[2].trim(), start: isoVN(start), end: isoVN(end), src: 'official', img: a.banner || '' });
    }
    return out;
  };
  const afterUpdate = ver => patch && (!ver || ver === patch.ver) ? new Date(+patch.start + cfg.maint * 36e5) : null;

  for (const a of anns) {
    const html = body[a.ann_id]?.content || '', text = htmlToText(html);
    const title = clean(a.title) || clean(a.subtitle) || clean(body[a.ann_id]?.title) || (text.split('\n')[0] || '').slice(0, 120);
    if (!title) continue;
    if (game === 'zzz' && /Limited-Time Channels/i.test(title)) { items.push(...zzzChannels(a, text, title)); continue; }
    articles.push({ id: `${game}-ann-${a.ann_id}`, title, text, img: a.banner || '' });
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
    const isWish = game === 'gi' ? /^Event Wish/i.test(title) : /Signal Search|Exclusive Channel|W-Engine Channel|Bangboo Channel|An Outstanding Partner|Channels?\b/i.test(title);
    const base = { id: `${game}-ann-${a.ann_id}`, game, start: isoVN(start), end: isoVN(end), src: 'official', img: a.banner || body[a.ann_id]?.banner || '' };
    if (approx) base.approxStart = true;
    if (isWish) {
      const f = game === 'gi' ? featuredGI(text, title) : featuredZZZ(text);
      const name = (title.match(/"([^"]+)"/) || [])[1] || title;
      const bannerType = /Chronicled/i.test(title) ? 'chronicled' : /Epitome|W-Engine|weapon/i.test(title) && !f.featured.length ? 'weapon' : /Bangboo|Outstanding Partner/i.test(title) ? 'bangboo' : 'character';
      items.push({ ...base, kind: 'banner', bannerType, title: name, featured: f.featured, fourStar: f.fourStar, weapon: f.weapon || undefined });
    } else {
      const reward = rewardOf(text);
      const ev = { ...base, kind: 'event', title: shortTitle(title), fullTitle: title, free: !!reward && !/purchase|bundle|top-up/i.test(title) };
      if (reward) ev.reward = reward;
      items.push(ev);
    }
  }
  return { items, articles, patch, note: `${anns.length} thông báo, ${items.length} mục lịch` };
}
