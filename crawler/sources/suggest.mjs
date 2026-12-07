// Weekly game suggestions for the Offline tab. Haiku proposes titles from Astera's taste; every
// title is then checked on Steam (it must exist; VND price and art come from Steam, not the model).
import { tmpdir } from 'node:os';
import { http } from '../lib/util.mjs';
import { askJson, HAIKU } from '../ai/claude.mjs';

const vnd = n => n == null ? '' : new Intl.NumberFormat('vi-VN').format(Math.round(n / 100)) + '₫';
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');

export async function suggestGames(prefs, previous = []) {
  const own = [...(prefs.wishlist || []).map(w => w.name), ...(prefs.newsGames || [])];
  const taste = prefs.taste || 'nông trại thư giãn, pixel art chi tiết, không khí lạnh và huyền bí';
  const prompt = `Suggest PC games on Steam for a player whose taste is: "${taste}". They already follow: ${own.join(', ') || 'nothing'}. Earlier suggestions to avoid repeating: ${previous.map(s => s.name).join(', ') || 'none'}.
Return ONLY JSON: {"suggestions":[{"name":"exact Steam store title","why":"one short sentence in Vietnamese, neutral tone, no pronouns for the player"}]} with 8 released games that are on Steam. No prose.`;
  const { data } = await askJson(HAIKU, prompt, tmpdir());
  const out = [];
  for (const s of (data.suggestions || []).slice(0, 10)) {
    if (out.length >= 4) break;
    if (!s.name || own.some(o => norm(o) === norm(s.name))) continue;
    try {
      const r = await http(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(s.name)}&cc=vn&l=english`);
      const hit = (r.items || []).find(i => norm(i.name) === norm(s.name)) || (r.items || []).find(i => norm(i.name).startsWith(norm(s.name)));
      if (!hit) continue; // the model named something Steam does not have: dropped
      const d = (await http(`https://store.steampowered.com/api/appdetails?appids=${hit.id}&cc=vn&l=english`))[hit.id]?.data;
      if (!d || d.release_date?.coming_soon) continue;
      const po = d.price_overview;
      out.push({ name: d.name, appid: hit.id, why: String(s.why || '').slice(0, 160), price: po ? vnd(po.final) : d.is_free ? 'Miễn phí' : '', discount: po?.discount_percent || 0, url: `https://store.steampowered.com/app/${hit.id}`, imgSrc: d.header_image, game: 'steam' });
    } catch {}
  }
  if (!out.length) throw new Error('không gợi ý nào qua được bước kiểm tra trên Steam');
  return out;
}
