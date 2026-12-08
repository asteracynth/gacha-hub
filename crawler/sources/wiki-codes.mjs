// Redemption codes with expiry dates from the game wikis (community tier, kept current by editors).
// Only the "Active Codes" part of the page is read. Expiry on the wiki is a UTC date.
import { http } from '../lib/util.mjs';

const PAGES = { gi: ['genshin-impact.fandom.com', 'Promotional_Code'], zzz: ['zenless-zone-zero.fandom.com', 'Redemption_Code'], hsr: ['honkai-star-rail.fandom.com', 'Redemption_Code'] };
// Splits {{Name|a|b{{x|y}}|c}} into top-level params, nested templates kept whole.
function* templates(wt, nameRe) {
  for (let i = wt.indexOf('{{'); i >= 0; i = wt.indexOf('{{', i + 2)) {
    let depth = 0, j = i, parts = [], cur = '';
    for (; j < wt.length; j++) {
      if (wt.startsWith('{{', j)) { depth++; if (depth > 1) cur += '{{'; j++; continue; }
      if (wt.startsWith('}}', j)) { depth--; if (depth === 0) break; cur += '}}'; j++; continue; }
      if (wt[j] === '|' && depth === 1) { parts.push(cur); cur = ''; continue; }
      cur += wt[j];
    }
    parts.push(cur);
    if (nameRe.test(parts[0].trim())) yield parts.slice(1);
  }
}

export async function crawlWikiCodes(game) {
  const [host, page] = PAGES[game];
  const r = await http(`https://${host}/api.php?action=parse&page=${page}&prop=wikitext&format=json`);
  let wt = (r.parse?.wikitext?.['*'] || '').replace(/<!--[\s\S]*?-->/g, '');
  if (!wt) throw new Error('trang code trống');
  const cut = wt.search(/==\s*(Expired|Inactive|History)[^=]*==/i);
  if (cut > 0) wt = wt.slice(0, cut);
  const codes = [], now = Date.now();
  for (const params of templates(wt, /^(Redemption )?Code Row$/i)) {
    // positional: code, server, reward, discovery date, expiry   (named params like ref= are skipped)
    const pos = params.filter(p => !/^\s*\w+\s*=/.test(p)).map(p => p.trim());
    if (params.some(p => /^\s*notacode\s*=\s*yes/i.test(p))) continue;
    const [code, server, reward, found, expiry] = pos;
    if (!code || /^(CN|SAR)$/i.test(server || '') || /\s|http|\{/.test(code)) continue;
    const exp = /^\d{4}-\d{2}-\d{2}$/.test(expiry || '') ? `${expiry}T23:59:00+00:00` : null;
    // an old code with no known expiry is most likely dead: keep only recent ones
    if (!exp && !(found && now - new Date(found) < 120 * 864e5)) continue;
    const list = (reward || '').replace(/^\{\{Item List\|/i, '').replace(/\|mode=\w+\}\}$|\}\}$/g, '');
    const rw = list.split(';').map(x => { const [n, q] = x.split('*'); return n ? `${n.trim()}${q ? ' ×' + q.trim() : ''}` : ''; }).filter(Boolean).join(', ');
    for (const c of code.split(/[;,]/).map(s => s.trim()).filter(Boolean)) {
      codes.push({ game, code: c.toUpperCase(), reward: rw, expires: exp, expiresNote: exp ? 'Hạn theo wiki (giờ UTC)' : 'Chưa rõ hạn', found: found || null, src: 'wiki', url: `https://${host}/wiki/${page}` });
    }
  }
  if (!codes.length) {
    const at = wt.search(/code/i);
    console.log(`[wiki ${game}] không đọc được dòng code nào. Mẫu trang:\n` + wt.slice(Math.max(0, at - 200), at + 1500));
  }
  return { codes, note: `${codes.length} code còn hiệu lực trên wiki` };
}
