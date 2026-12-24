// Canonical pull currencies and tickets per game.
// Keep in sync with data/rules/income.json and the fallback list in web/app.js.
export const PULL_CURRENCIES = {
  gi:  { currency: 'Primogem', currencyVi: 'Nguyên Thạch', paidCurrency: 'Genesis Crystal', paidCurrencyVi: 'Đá Sáng Thế', tickets: ['Intertwined Fate'] },
  zzz: { currency: 'Polychrome', currencyVi: 'Film Màu', paidCurrency: 'Monochrome', paidCurrencyVi: 'Film Trắng Đen', tickets: ['Encrypted Master Tape', 'Master Tape', 'Boopon'] },
  hsr: { currency: 'Stellar Jade', currencyVi: 'Ngọc Ánh Sao', paidCurrency: 'Oneiric Shard', paidCurrencyVi: 'Mộng Ước Viễn Cổ', tickets: ['Star Rail Special Pass', 'Star Rail Pass'] },
  ww:  { currency: 'Astrite', currencyVi: 'Tinh Thanh', paidCurrency: 'Lunite', tickets: ['Radiant Tide', 'Lustrous Tide', 'Forging Tide'] }
};

const escRe = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const pluralRe = name => /s$/i.test(name) ? `${escRe(name)}(?:es)?` : `${escRe(name)}s?`;

export const CURRENCY_NAMES = Object.values(PULL_CURRENCIES).map(g => g.currency);
export const PAID_CURRENCY_NAMES = Object.values(PULL_CURRENCIES).map(g => g.paidCurrency).filter(Boolean);
export const CURRENCY_NAMES_VI = Object.values(PULL_CURRENCIES).flatMap(g => [g.currencyVi, g.paidCurrencyVi].filter(Boolean));
export const TICKET_NAMES = Object.values(PULL_CURRENCIES).flatMap(g => g.tickets || []);

// Exact match for a single reward item name (e.g. "Stellar Jade", "Primogems")
export const PULL_CURRENCY_EXACT_RE = new RegExp(`^(?:${CURRENCY_NAMES.map(pluralRe).join('|')})$`, 'i');
// Substring match inside reward text (e.g. "Stellar Jade ×300")
export const PULL_CURRENCY_RE = new RegExp(`\\b(?:${CURRENCY_NAMES.map(pluralRe).join('|')})\\b`, 'i');
// Matches "<currency or ticket> ×<amount>" in announcement text (longer names listed before shorter prefixes)
export const REWARD_AMOUNT_RE = new RegExp(`(${[...CURRENCY_NAMES, ...TICKET_NAMES].map(pluralRe).join('|')})\\s*[×x*]\\s*(\\d+(?:,\\d{3})*)`, 'gi');

// Singularizes matched currency/ticket names without mangling words ending in "ss" (e.g. "Pass")
export const singularCurrency = name => String(name || '').trim().replace(/Passes$/i, 'Pass').replace(/(?<!s)s$/i, '').trim();
