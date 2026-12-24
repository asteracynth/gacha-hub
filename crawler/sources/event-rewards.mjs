// Rewards an official notice names in words, without "×amount" (those are rewardOf() in hoyo-ann.mjs).
// Only fixed sentence shapes are read; anything vague ("corresponding rewards") gives ''.
import { PULL_CURRENCY_EXACT_RE, singularCurrency } from '../lib/currencies.mjs';
import { uniq } from '../lib/util.mjs';

// a sentence about money, the shop, spending or a contest never states a sure free reward
export const PAID_SENTENCE_RE = /\b(?:purchas\w*|buy\w*|shop|store|bundles?|packages?|paid|top(?:ping)?[- ]?up|costs?|price\w*|discount\w*|refund\w*|Echoes|spend\w*|exchang\w*|consum\w*|pay\w*|raffles?|lottery|lucky draw|rank\w*|winners?)\b/i;
const GET = String.raw`\b(?:obtain|receive|claim|get|earn)\b`;
const LIST_AFTER_COLON_RE = new RegExp(`${GET}[^.!?\\n]{0,40}?\\brewards?\\s*:\\s*([^\\n]+)`, 'i');
const BEFORE_OTHERS_RE = new RegExp(`${GET}([^.!?\\n]*?)\\band (?:other|more) rewards\\b`, 'i');
const BRACKETED_RE = new RegExp(`\\bto (?:obtain|receive|claim|get) (\\[[^\\]\\n]+\\] [^.!?,\\n]+)`, 'i');
const INCLUDING_RE = /\brewards?,?\s+including\s+([^.!?\n]+)/i;
const GENERIC_RE = /^(?:and |other |more\b)|^(?:etc|more)$|\b(?:materials?|rewards?|items?|resources)$|^(?:Intimacy Points|Fragments|Clues|Spyglasses|Ink Trace)$/i;
// the run of quoted names right after the colon; quotes further on may be stages or conditions
const QUOTED_LIST_RE = /^(?:[^"“”.!?]{0,40}["“][^"“”]*[^"“”.!?]["”])*(?:[^"“”.!?]{0,40}["“][^"“”]+[.!?]["”])?/; // a quote ending the sentence ends the list
const quoted = s => [...s.matchAll(/["“]([^"“”]+)["”]/g)].map(m => m[1]);

function cleanName(s) {
  const n = String(s).replace(/^\s*(?:and\s+)?/i, '').replace(/\[[^\]]*\]\s*(?=\S)/g, '').replace(/^your choice of\s+/i, '')
    .replace(/["“”[\]]/g, '').replace(/^(?:a|an|the)\s+(?=[A-Z])/, '').replace(/[\s.,;:!]+$/, '').trim();
  if (!n || n.length > 60 || GENERIC_RE.test(n) || !/^(?:[A-Z0-9]|one of )/.test(n)) return '';
  return PULL_CURRENCY_EXACT_RE.test(n) ? singularCurrency(n) : n;
}

export function statedReward(text) {
  const names = [];
  for (const line of String(text || '').split('\n')) {
    // a quoted name may end with a full stop ('"Berry Crumble Roll."'), so shapes are matched per line
    const sentences = line.split(/(?<=[.!?]["”]?)\s+/);
    if (sentences.some(s => PAID_SENTENCE_RE.test(s))) continue;
    const colon = line.match(LIST_AFTER_COLON_RE), others = line.match(BEFORE_OTHERS_RE), one = line.match(BRACKETED_RE), inc = line.match(INCLUDING_RE);
    if (colon) names.push(...quoted((colon[1].match(QUOTED_LIST_RE) || [''])[0]));
    else if (others) names.push(...quoted(others[1]));
    else if (inc) names.push(...inc[1].split(/,\s*/));
    else if (one) names.push(one[1]);
  }
  const all = uniq(names.map(cleanName).filter(Boolean));
  const pull = all.filter(n => PULL_CURRENCY_EXACT_RE.test(n));
  return [...pull, ...all.filter(n => !pull.includes(n))].slice(0, 3).join(', ');
}
