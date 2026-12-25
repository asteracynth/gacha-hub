// Redemption codes with expiry dates from the game wikis (community tier, kept current by editors).
// Only the "Active Codes" part of the page is read. Expiry on the wiki is a UTC date.
// Row layout, checked on the real wikitext of each page (2026-12-23):
//   GI:      {{Code Row|code|server|reward|discovery|expiry|notes|ref=...}}
//   HSR/ZZZ: {{Redemption Code Row|code|ref=...|server|reward|discovery|expiry}}
// ref= is named and skipped, so the positional values are always code, server, reward, discovery, expiry.
// Expiry: "YYYY-MM-DD" or "YYYY-MM-DD HH:MM"; "unknown", "indef" or blank mean no known expiry; "exp" means already expired.
import { http } from '../lib/util.mjs';

const PAGES = { gi: ['genshin-impact.fandom.com', 'Promotional_Code'], zzz: ['zenless-zone-zero.fandom.com', 'Redemption_Code'], hsr: ['honkai-star-rail.fandom.com', 'Redemption_Code'] };
const DAY = 864e5;

// Splits {{Name|a|b{{x|y}}|c}} into top-level params. Pipes inside nested {{templates}}, [[links]] and <ref> tags stay put.
function* templates(wt, nameRe) {
  for (let i = wt.indexOf('{{'); i >= 0; i = wt.indexOf('{{', i + 2)) {
    let depth = 0, links = 0, j = i, parts = [], cur = '';
    for (; j < wt.length; j++) {
      if (wt.startsWith('{{', j)) { depth++; if (depth > 1) cur += '{{'; j++; continue; }
      if (wt.startsWith('}}', j)) { depth--; if (depth === 0) break; cur += '}}'; j++; continue; }
      if (wt.startsWith('[[', j)) { links++; cur += '[['; j++; continue; }
      if (links && wt.startsWith(']]', j)) { links--; cur += ']]'; j++; continue; }
      if (/^<ref[\s>\/]/.test(wt.slice(j, j + 5))) {
        const close = wt.indexOf('>', j);
        let end = close + 1;
        if (wt[close - 1] !== '/') { const e = wt.indexOf('</ref>', close); end = e < 0 ? wt.length : e + 6; }
        cur += wt.slice(j, end); j = end - 1; continue;
      }
      if (wt[j] === '|' && depth === 1 && links === 0) { parts.push(cur); cur = ''; continue; }
      cur += wt[j];
    }
    parts.push(cur);
    if (nameRe.test(parts[0].trim())) yield parts.slice(1);
  }
}

// Discovery date: "YYYY-MM-DD" -> epoch ms, or null when missing/invalid.
function parseFound(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec((s || '').trim());
  if (!m) return null;
  const t = Date.UTC(+m[1], +m[2] - 1, +m[3]);
  return new Date(t).getUTCDate() === +m[3] ? t : null;
}

// Reward: GI writes "Item*qty;..." as plain text, HSR/ZZZ wrap it in {{Item List|...}}. A server code or a date there means the columns moved.
function rewardOk(s) {
  const v = (s || '').trim();
  return v !== '' && !/^(NA|EU|SEA|CN|SAR|A|G)$/i.test(v) && !/^\d{4}-\d{2}-\d{2}/.test(v);
}

// Expiry: { kind: 'date', iso, time } | { kind: 'unknown' } | { kind: 'expired' } | { kind: 'bad' }.
function parseExpiry(s) {
  const v = (s || '').trim();
  if (/^exp(ired)?$/i.test(v)) return { kind: 'expired' };
  if (/^(unknown|indef|indefinite)?$/i.test(v)) return { kind: 'unknown' };
  const m = /^(\d{4})-(\d{2})-(\d{2})(?:\s+(\d{1,2}):(\d{2}))?$/.exec(v);
  if (!m) return { kind: 'bad' };
  const hh = (m[4] || '23').padStart(2, '0'), mi = m[5] || '59';
  const time = Date.UTC(+m[1], +m[2] - 1, +m[3], +hh, +mi);
  if (+hh > 23 || +mi > 59 || new Date(time).getUTCDate() !== +m[3]) return { kind: 'bad' };
  return { kind: 'date', iso: `${m[1]}-${m[2]}-${m[3]}T${hh}:${mi}:00+00:00`, time };
}

export async function crawlWikiCodes(game, { fetchJson = http, now = Date.now() } = {}) {
  const [host, page] = PAGES[game];
  const r = await fetchJson(`https://${host}/api.php?action=parse&page=${page}&prop=wikitext&format=json`);
  let wt = (r.parse?.wikitext?.['*'] || '').replace(/<!--[\s\S]*?-->/g, '');
  if (!wt) throw new Error('trang code trống');
  const cut = wt.search(/==\s*(Expired|Inactive|History)[^=]*==/i);
  if (cut > 0) wt = wt.slice(0, cut);
  const codes = [];
  let rows = 0, bad = 0;
  for (const params of templates(wt, /^(Redemption )?Code Row$/i)) {
    if (params.some(p => /^\s*notacode\s*=\s*yes/i.test(p))) continue;
    const pos = params.filter(p => !/^\s*\w+\s*=/.test(p)).map(p => p.trim());
    const [code, server, reward, found, expiry] = pos;
    if (!code || /\s|http|\{/.test(code)) continue;
    rows++;
    const foundTime = parseFound(found), ex = parseExpiry(expiry);
    // unreadable cells are counted: too many of them means the wiki moved its columns
    if (foundTime === null || ex.kind === 'bad' || !rewardOk(reward)) bad++;
    // a missing discovery date only matters when the expiry is unknown too
    if (ex.kind === 'bad' || !rewardOk(reward) || (foundTime === null && ex.kind !== 'date')) continue;
    if (ex.kind === 'expired' || /^(CN|SAR)$/i.test(server || '')) continue;
    // known expiry: drop once past; unknown expiry: keep only codes found in the last 120 days
    if (ex.kind === 'date' ? ex.time < now : now - foundTime >= 120 * DAY) continue;
    const list = (reward || '').replace(/^\{\{Item List\|/i, '').replace(/\|mode=\w+\}\}$|\}\}$/g, '');
    const rw = list.split(';').map(x => { const [n, q] = x.split('*'); return n ? `${n.trim()}${q ? ' ×' + q.trim() : ''}` : ''; }).filter(Boolean).join(', ');
    for (const c of code.split(/[;,]/).map(s => s.trim()).filter(Boolean)) {
      codes.push({ game, code: c.toUpperCase(), reward: rw, expires: ex.kind === 'date' ? ex.iso : null, expiresNote: ex.kind === 'date' ? 'Hạn theo wiki (giờ UTC)' : 'Chưa rõ hạn', found: found.trim() || null, src: 'wiki', url: `https://${host}/wiki/${page}` });
    }
  }
  if (!codes.length && !rows) {
    const at = wt.search(/code/i);
    console.log(`[wiki ${game}] không đọc được dòng code nào. Mẫu trang:\n` + wt.slice(Math.max(0, at - 200), at + 1500));
  }
  const warn = !rows ? `wiki ${game}: đọc được 0 dòng code, có thể wiki đã đổi cấu trúc bảng`
    : bad * 2 > rows ? `wiki ${game}: ${bad}/${rows} dòng code có ngày hoặc phần thưởng không đọc được, có thể wiki đã đổi cấu trúc bảng` : null;
  return { codes, note: `${codes.length} code còn hiệu lực trên wiki`, ...(warn ? { warn } : {}) };
}
