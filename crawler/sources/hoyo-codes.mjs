// Active redemption codes from hoyo-codes.seria.moe (automated checker using genshin.py).
import { http } from '../lib/util.mjs';

const GAME_PARAM = {
  pp: 'hyg',
  gi: 'genshin',
  zzz: 'nap',
  hsr: 'hkrpg'
};

const REDEEM_URL = {
  pp: 'https://planet.hoyoverse.com/en-us/redeem',
  gi: 'https://genshin.hoyoverse.com/en/gift',
  zzz: 'https://zenless.hoyoverse.com/redemption',
  hsr: 'https://hsr.hoyoverse.com/gift'
};

function cleanReward(raw) {
  const s = String(raw || '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s) return '';
  if (s.includes('*') && (s.includes(';') || /^[^,;]+\*\s*\d+(?:,\d{3})*/.test(s))) {
    return s
      .split(';')
      .map(part => {
        const idx = part.indexOf('*');
        if (idx === -1) return part.trim();
        const name = part.slice(0, idx).trim();
        const qty = part.slice(idx + 1).trim();
        return name ? (qty ? `${name} ×${qty}` : name) : '';
      })
      .filter(Boolean)
      .join(', ');
  }
  return s;
}

export async function crawlHoyoCodes(game) {
  const param = GAME_PARAM[game];
  if (!param) throw new Error(`Game không hỗ trợ hoyo-codes: ${game}`);

  const data = await http(`https://hoyo-codes.seria.moe/codes?game=${param}`);
  const list = Array.isArray(data?.codes) ? data.codes : [];
  const url = REDEEM_URL[game];

  const codes = [];
  const seen = new Set();
  for (const c of list) {
    if (!c || !c.code) continue;
    if (c.status && c.status !== 'OK') continue;
    const code = String(c.code).trim().toUpperCase();
    if (!code || seen.has(code)) continue;
    seen.add(code);
    codes.push({
      game,
      code,
      reward: cleanReward(c.rewards),
      expires: null,
      expiresNote: 'Kiểm tra tự động (hoyo-codes)',
      found: null,
      src: 'community',
      url
    });
  }

  return { codes, note: `${codes.length} code còn hiệu lực (hoyo-codes)` };
}
