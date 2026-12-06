// Steam: VND prices for the wishlist and news for followed games.
import { http } from '../lib/util.mjs';

async function appId(name, cache) {
  if (cache[name]) return cache[name];
  const r = await http(`https://store.steampowered.com/api/storesearch/?term=${encodeURIComponent(name)}&cc=vn&l=english`);
  const items = r.items || [];
  const hit = items.find(i => i.name.toLowerCase() === name.toLowerCase()) || items[0];
  if (!hit) throw new Error(`không tìm thấy "${name}" trên Steam`);
  return (cache[name] = hit.id);
}
const vnd = n => n == null ? '' : new Intl.NumberFormat('vi-VN').format(Math.round(n / 100)) + '₫';

export async function crawlSteam(prefs, ids = {}) {
  const prices = [], news = [], errors = [];
  for (const w of prefs.wishlist || []) {
    try {
      const id = await appId(w.name, ids);
      const r = await http(`https://store.steampowered.com/api/appdetails?appids=${id}&cc=vn&l=english`);
      const d = r[id]?.data || {}, po = d.price_overview;
      prices.push({ name: w.name, appid: id, currency: po?.currency || 'VND', price: po ? vnd(po.final) : (d.is_free ? 'Miễn phí' : d.release_date?.coming_soon ? 'Chưa phát hành' : ''), original: po && po.discount_percent ? vnd(po.initial) : '', discount: po?.discount_percent || 0, url: `https://store.steampowered.com/app/${id}`, img: d.header_image || '' });
    } catch (e) { errors.push(`${w.name}: ${e.message}`); }
  }
  for (const name of [...new Set([...(prefs.newsGames || []), ...(prefs.wishlist || []).map(w => w.name)])]) {
    try {
      const id = await appId(name, ids);
      const r = await http(`https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=${id}&count=4&maxlength=400&format=json`);
      for (const n of r.appnews?.newsitems || []) {
        if (n.feed_type !== 1 && !/steam_community_announcements/.test(n.feedname)) continue; // official posts only
        news.push({ id: `steam-${n.gid}`, game: name, title: n.title, summary: n.contents.replace(/\[[^\]]+\]|<[^>]+>|https?:\S+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 240), date: new Date(n.date * 1000).toISOString().slice(0, 10), url: n.url, source: 'Steam', tag: /patch|update|hotfix/i.test(n.title) ? 'update' : 'news', big: /release|launch|1\.0|major update|DLC/i.test(n.title) });
      }
    } catch (e) { errors.push(`${name}: ${e.message}`); }
  }
  return { prices, news, ids, errors };
}
