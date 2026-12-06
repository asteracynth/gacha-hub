// Step 3 eval, part 2: runs Haiku 5.5 and Sonnet 5.5 on each saved article (text + pictures),
// scores every field against the hand-written gold answers and writes reports/eval/report.md.
import { readFile, writeFile } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);

const DIR = new URL('../../reports/eval/', import.meta.url);
const ART = new URL('articles/', DIR);
const MODELS = [['Haiku 5.5', 'claude-haiku-5-5'], ['Sonnet 5.5', 'claude-sonnet-5-5']];
const index = JSON.parse(await readFile(new URL('index.json', DIR), 'utf8'));
const gold = JSON.parse(await readFile(new URL('gold.json', DIR), 'utf8'));

export const PROMPT = (title, text, images) => `You extract schedule data for a gacha game tracker from one official article.
Article title: ${title}
${images.length ? `The article has pictures; rewards, banners and calendars are often only in them. Read every one of these files before answering: ${images.join(', ')}` : 'The article has no pictures.'}

Article text:
"""
${text.slice(0, 60000)}
"""

Return ONLY one JSON object, no prose, with this shape:
{"events":[{"title":"","start":null,"end":null,"rewards":[{"name":"","qty":0}],"free":true}],
 "banners":[{"name":"","featured":[],"fourStar":[],"start":null,"end":null}],
 "codes":[{"code":"","reward":"","expires":null}]}
Rules:
- Copy dates and times exactly as written in the article or picture ("2026/11/27 10:00", "After the Version 3.4 update"). Never convert time zones, never guess a date that is not shown.
- rewards: every reward item with its quantity as shown (Primogem 420 -> {"name":"Primogem","qty":420}). Use English item names as written.
- free: true when the rewards are obtained by playing or logging in, false when they need a purchase.
- featured: limited 5-star / S-rank characters or items of a banner; fourStar: 4-star / A-rank rate-up ones. Names only, no epithets or elements.
- Leave a list empty when the article has nothing of that kind.`;

const norm = s => String(s ?? '').toLowerCase().normalize('NFD').replace(/[^a-z0-9/:.]+/g, '');
// dates compared on month/day (+ time when given); 'after the version X.Y update' compared on the version
const ndate = s => {
  if (s == null) return null;
  const t = String(s), v = t.match(/version (\d+\.\d+)/i);
  if (/after/i.test(t) && v) return `after-${v[1]}`;
  const m = t.match(/(?:(\d{4})[\/-])?(\d{1,2})[\/-](\d{1,2})(?:[ T](\d{1,2}):(\d{2}))?/);
  return m ? `${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}${m[4] ? ` ${m[4].padStart(2, '0')}:${m[5]}` : ''}` : norm(t);
};
const sameTitle = (a, b) => { const x = norm(a), y = norm(b); return x && y && (x.includes(y.slice(0, 12)) || y.includes(x.slice(0, 12))); };

function score(out, g) {
  const checks = [];
  const add = (field, ok, want, got) => checks.push({ field, ok, want, got });
  for (const ge of g.events || []) {
    const e = (out.events || []).find(x => sameTitle(x.title, ge.title));
    add(`sự kiện "${ge.title}"`, !!e, 'có', e ? 'có' : 'thiếu');
    if (!e) continue;
    if ('start' in ge) add(`  bắt đầu`, ndate(e.start) === ndate(ge.start), ge.start, e.start);
    if ('end' in ge) add(`  kết thúc`, ndate(e.end) === ndate(ge.end), ge.end, e.end);
    for (const r of ge.rewards || []) {
      const hit = (e.rewards || []).find(x => sameTitle(x.name, r.name));
      add(`  quà ${r.name}${r.qty != null ? ' ×' + r.qty : ''}`, !!hit && (r.qty == null || Number(hit.qty) === Number(r.qty)), r.qty ?? 'có', hit ? (hit.qty ?? 'có') : 'thiếu');
    }
    const extra = (e.rewards || []).filter(x => !(ge.rewards || []).some(r => sameTitle(x.name, r.name)));
    if ((ge.rewards || []).length && !ge.partial) add(`  không bịa quà`, extra.length === 0, 'không', extra.map(x => `${x.name}×${x.qty}`).join(', ') || 'không');
    if ('free' in ge) add(`  miễn phí`, e.free === ge.free, ge.free, e.free);
  }
  for (const gb of g.banners || []) {
    const b = (out.banners || []).find(x => sameTitle(x.name, gb.name) || (x.featured || []).some(f => (gb.featured || []).some(y => sameTitle(f, y))));
    add(`banner "${gb.name}"`, !!b, 'có', b ? 'có' : 'thiếu');
    if (!b) continue;
    if (gb.featured) add(`  nhân vật chính`, JSON.stringify((b.featured || []).map(norm).sort()) === JSON.stringify(gb.featured.map(norm).sort()), gb.featured.join(', '), (b.featured || []).join(', '));
    if (gb.fourStar) add(`  4★`, JSON.stringify((b.fourStar || []).map(norm).sort()) === JSON.stringify(gb.fourStar.map(norm).sort()), gb.fourStar.join(', '), (b.fourStar || []).join(', '));
    if ('start' in gb) add(`  bắt đầu`, ndate(b.start) === ndate(gb.start), gb.start, b.start);
    if ('end' in gb) add(`  kết thúc`, ndate(b.end) === ndate(gb.end), gb.end, b.end);
  }
  if ((g.events || []).length === 0 && (out.events || []).length) add('không bịa sự kiện', false, 0, out.events.length);
  return checks;
}

async function ask(model, a) {
  const txt = await readFile(new URL(`${a.id}.txt`, ART), 'utf8');
  const prompt = PROMPT(a.title, txt.split('\n').slice(4).join('\n'), a.images || []);
  const t0 = Date.now();
  try {
    const { stdout } = await run('claude', ['-p', prompt, '--model', model, '--output-format', 'json', '--allowedTools', 'Read', '--max-turns', '12'], { cwd: ART.pathname, maxBuffer: 20e6, timeout: 300000, env: { ...process.env } });
    const res = JSON.parse(stdout);
    const m = String(res.result || '').match(/\{[\s\S]*\}/);
    return { out: m ? JSON.parse(m[0]) : null, raw: res.result, ms: Date.now() - t0, usd: res.total_cost_usd || 0, error: m ? null : 'không có JSON' };
  } catch (e) { return { out: null, ms: Date.now() - t0, usd: 0, error: String(e.message || e).slice(0, 300) }; }
}

const rows = [], detail = [], raw = {};
for (const a of index) {
  if (!gold[a.id]) continue;
  for (const [label, model] of MODELS) {
    const r = await ask(model, a);
    raw[`${a.id}|${label}`] = r.out ?? r.raw ?? r.error;
    const checks = r.out ? score(r.out, gold[a.id]) : [{ field: 'đọc được JSON', ok: false, want: 'JSON', got: r.error }];
    const ok = checks.filter(c => c.ok).length;
    rows.push({ id: a.id, title: a.title, label, ok, total: checks.length, ms: r.ms, usd: r.usd });
    detail.push(`### ${a.id} · ${label}: ${ok}/${checks.length} (${(r.ms / 1000).toFixed(1)} giây)\n` + checks.filter(c => !c.ok).map(c => `- ✗ ${c.field}: cần \`${c.want}\`, model trả \`${c.got}\``).join('\n'));
    console.log(`${a.id} ${label}: ${ok}/${checks.length}`);
  }
}
const sum = label => { const rs = rows.filter(r => r.label === label); return { ok: rs.reduce((a, r) => a + r.ok, 0), total: rs.reduce((a, r) => a + r.total, 0), s: rs.reduce((a, r) => a + r.ms, 0) / 1000, usd: rs.reduce((a, r) => a + r.usd, 0) }; };
let md = `# Eval bóc tách bằng AI (bước 3)\n\nChạy lúc ${new Date().toISOString()}. Mỗi bài gửi cả chữ lẫn ảnh. Chấm từng trường so với đáp án viết tay trong \`gold.json\`.\n\n| Model | Đúng | Tỉ lệ | Thời gian | Chi phí tương đương |\n|---|---|---|---|---|\n`;
for (const [label] of MODELS) { const s = sum(label); md += `| ${label} | ${s.ok}/${s.total} | ${(100 * s.ok / Math.max(1, s.total)).toFixed(0)}% | ${s.s.toFixed(0)} giây | ${s.usd.toFixed(3)} $ |\n`; }
md += `\n## Từng bài\n\n| Bài | ${MODELS.map(m => m[0]).join(' | ')} |\n|---|${MODELS.map(() => '---').join('|')}|\n`;
for (const a of index.filter(a => gold[a.id])) md += `| ${a.title.slice(0, 60)} | ${MODELS.map(([l]) => { const r = rows.find(x => x.id === a.id && x.label === l); return r ? `${r.ok}/${r.total}` : '-'; }).join(' | ')} |\n`;
md += `\n## Lỗi chi tiết\n\n${detail.join('\n\n')}\n`;
await writeFile(new URL('report.md', DIR), md);
await writeFile(new URL('outputs.json', DIR), JSON.stringify(raw, null, 1));
console.log(md);
