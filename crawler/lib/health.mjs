// Health rules shared by every source. A source that "worked" but returned nothing must not report ok.
// - r.warn (string): the source itself saw something odd (e.g. Identity V parsed 0 events).
// - opts.expectsItems (per-source flag in run.mjs, for primary calendar sources): no items and no floating items.
// A warning never discards data: the previous data of that game is kept as before.
export function sourceWarning(r, { expectsItems = false } = {}) {
  if (!r || typeof r !== 'object') return 'trả về dữ liệu không hợp lệ';
  if (r.warn) return String(r.warn);
  const has = k => Array.isArray(r[k]) && r[k].length > 0;
  if (expectsItems && !has('items') && !has('floating')) return 'trả về 0 mục lịch (nguồn có thể đã đổi cấu trúc)';
  return '';
}

// ok = names of sources that ran, bad = names that threw, warned = [{ name, msg }] ran but looked wrong
export function gameHealth({ ok, bad, warned = [] }) {
  const status = !ok.length ? 'error' : (bad.length || warned.length) ? 'warn' : 'ok';
  const parts = [];
  if (bad.length) parts.push(`Không lấy được: ${bad.join(', ')}. Giữ dữ liệu cũ cho phần này.`);
  if (warned.length) parts.push(`Cảnh báo: ${warned.map(w => `${w.name} (${w.msg})`).join('; ')}.`);
  return { status, note: parts.join(' ') };
}
