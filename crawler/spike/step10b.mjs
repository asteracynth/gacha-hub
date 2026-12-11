// Step 10b: CSS rules of the events calendar (design reference), one event detail page, ld+json
import { mkdir, writeFile } from 'node:fs/promises';
import { http, htmlToText } from '../lib/util.mjs';
let s = '';
const w = x => { s += x + '\n'; };
const U = 'https://gameta.gg';
const html = await http(U + '/petit-planet/vi/events/', { as: 'text' });
const css = [...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)].map(m => m[1]);
w('stylesheets: ' + css.join(' | '));
let all = '';
for (const c of css) { try { all += '\n' + await http(c.startsWith('http') ? c : U + c, { as: 'text' }); } catch (e) { w('css lỗi ' + c + ' ' + e.message); } }
// inline <style> blocks too
for (const m of html.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) all += '\n' + m[1];
w(`css total ${all.length}`);
const rules = [...all.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(m => [m[1].trim(), m[2].trim()]).filter(([sel]) => /\.ev(cal|ticks|lanes?|ln|tr|bar|now|foot|row|pic|tx|wh|rw|ri)\b|\.st-(live|soon|end)|:root|--/.test(sel));
w('\n## CSS rules (' + rules.length + ')');
for (const [sel, body] of rules.slice(0, 80)) w(`${sel} { ${body} }`);
w('\n## :root vars'); for (const m of all.matchAll(/:root\{([^}]*)\}/g)) w(m[1].slice(0, 1500));
const ld = (html.match(/<script type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/) || [])[1]; w('\n## ld+json\n' + (ld || '').slice(0, 1500));
try { const d = await http(U + '/petit-planet/vi/events/jingle-its-starry-surprise-day/', { as: 'text' }); w('\n## detail page text\n' + htmlToText(d).slice(0, 2500)); } catch (e) { w('detail lỗi ' + e.message); }
await mkdir('reports/step10', { recursive: true });
await writeFile('reports/step10/css.txt', s);
console.log(s.slice(0, 1500));
