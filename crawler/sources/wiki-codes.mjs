// Redemption codes with expiry dates from the game wikis (community tier, kept current by editors).
// Only the "Active Codes" part of the page is read. Expiry on the wiki is a UTC date.
import { http } from '../lib/util.mjs';

const PAGES = { gi: ['genshin-impact.fandom.com', 'Promotional_Code'], zzz: ['zenless-zone-zero.fandom.com', 'Redemption_Code'] };
const NAMES = { 'Primogem': 'Primogem', 'Polychrome': 'Polychrome', 'Mora': 'Mora', 'Dennies': 'Dennies' };

export async function crawlWikiCodes(game) {
  const [host, page] = PAGES[game];
  const r = await http(`https://${host}/api.php?action=parse&page=${page}&prop=wikitext&format=json`);
  let wt = (r.parse?.wikitext?.['*'] || '').replace(/<!--[\s\S]*?-->/g, '');
  if (!wt) throw new Error('trang code trống');
  const cut = wt.search(/==\s*(Expired|Inactive|History)[^=]*==/i);
  if (cut > 0) wt = wt.slice(0, cut);
  const codes = [];
  for (const m of wt.matchAll(/\{\{Code Row([\s\S]*?)\}\}/g)) {
    const params = m[1].split('|').map(s => s.trim());
    // positional: '', code, server, reward, discovery, expiry, notes…   (named params like notacode=yes are skipped)
    const pos = params.filter((s, k) => k > 0 && !/^\w+=/.test(s));
    const [code, server, reward, found, expiry] = pos;
    if (!code || /notacode=yes/i.test(m[1]) || /^(CN|SAR)$/i.test(server || '') || /\s|http/.test(code)) continue;
    const exp = /^\d{4}-\d{2}-\d{2}$/.test(expiry || '') ? `${expiry}T23:59:00+00:00` : null;
    const rw = (reward || '').split(';').map(x => { const [n, q] = x.split('*'); return n ? `${(NAMES[n.trim()] || n.trim())}${q ? ' ×' + q.trim() : ''}` : ''; }).filter(Boolean).join(', ');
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
