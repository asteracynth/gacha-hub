// Calls Claude through the Claude Code CLI with the plan's OAuth token (CLAUDE_CODE_OAUTH_TOKEN).
// Pictures are passed as files in `cwd`; the model reads them with the Read tool.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);

export const HAIKU = 'claude-haiku-5-5', SONNET = 'claude-sonnet-5-5';
export const AI_CACHE_TTL_DAYS = 60;
export const aiAvailable = () => !!process.env.CLAUDE_CODE_OAUTH_TOKEN;

export function buildClaudeArgs(model, prompt, { turns = 20, allowedTools = ['Read'] } = {}) {
  const args = ['-p', prompt, '--model', model, '--output-format', 'json'];
  const tools = Array.isArray(allowedTools)
    ? allowedTools.filter(Boolean).map(String)
    : (allowedTools ? [String(allowedTools)] : []);
  if (tools.length) args.push('--allowedTools', ...tools);
  args.push('--max-turns', String(turns));
  return args;
}

// One time budget for all AI calls of a run (time with at least one call in flight), so a slow model
// cannot take the whole job: what does not fit waits for the next run.
const CALL_MS = 420000, MIN_CALL_MS = 20000;
let budgetMs = Infinity, spentMs = 0, inFlight = 0, since = 0;
export function setAiBudget(ms) { budgetMs = ms; spentMs = 0; since = Date.now(); }
export const aiTimeLeft = () => budgetMs - spentMs - (inFlight ? Date.now() - since : 0);

// e.answered marks an error that comes after the model really answered (callers may cache that);
// a missing CLI, quota, network or timeout error has no such mark.
const answered = e => Object.assign(e, { answered: true });

export async function askJson(model, prompt, cwd, { turns = 20, allowedTools = ['Read'], exec = run } = {}) {
  const t0 = Date.now();
  const args = buildClaudeArgs(model, prompt, { turns, allowedTools });
  const left = aiTimeLeft();
  if (left < MIN_CALL_MS) throw new Error('hết thời gian AI của lượt này, chờ lượt sau');
  if (!inFlight++) since = Date.now();
  let stdout;
  try { ({ stdout } = await exec('claude', args, { cwd, maxBuffer: 20e6, timeout: Math.floor(Math.min(CALL_MS, left)), env: process.env })); }
  catch (e) { if (/"error_max_turns"/.test(String(e.stdout || ''))) answered(e); throw e; }
  finally { if (!--inFlight) spentMs += Date.now() - since; }
  const res = JSON.parse(stdout);
  if (res.is_error) {
    const e = new Error(String(res.result || res.subtype || 'Claude CLI báo lỗi').slice(0, 200));
    throw res.subtype === 'error_max_turns' ? answered(e) : e;
  }
  const m = String(res.result || '').match(/\{[\s\S]*\}/);
  if (!m) throw answered(new Error('model không trả JSON'));
  let data;
  try { data = JSON.parse(m[0]); } catch (e) { throw answered(e); }
  return { data, ms: Date.now() - t0, usd: res.total_cost_usd || 0, model };
}

// Prunes `tg:*`, `news:*`, and `offchar:*` entries in ai-cache.json older than maxAgeDays (default 60).
// Legacy entries missing a valid `at` timestamp are stamped with `now` so they start counting.
export function pruneAiCache(cache, { now = new Date(), maxAgeDays = AI_CACHE_TTL_DAYS, prefixes = ['tg:', 'news:', 'offchar:', 'title:'] } = {}) {
  if (!cache || typeof cache !== 'object') return { removed: 0, backfilled: 0, kept: 0 };
  const nowDate = now instanceof Date ? now : new Date(now);
  const nowMs = +nowDate;
  const nowIso = nowDate.toISOString();
  const maxAgeMs = maxAgeDays * 864e5;
  let removed = 0;
  let backfilled = 0;
  let kept = 0;

  for (const k of Object.keys(cache)) {
    if (!prefixes.some(p => k.startsWith(p))) continue;
    const val = cache[k];
    if (val == null) {
      delete cache[k];
      removed++;
      continue;
    }
    if (Array.isArray(val)) {
      cache[k] = { at: nowIso, entries: val };
      backfilled++;
      kept++;
      continue;
    }
    if (typeof val === 'string') {
      cache[k] = { at: nowIso, text: val };
      backfilled++;
      kept++;
      continue;
    }
    if (typeof val === 'object') {
      const atMs = Date.parse(val.at || '');
      if (!Number.isFinite(atMs)) {
        cache[k] = { ...val, at: nowIso };
        backfilled++;
        kept++;
        continue;
      }
      if (nowMs - atMs > maxAgeMs) {
        delete cache[k];
        removed++;
      } else {
        kept++;
      }
    }
  }
  return { removed, backfilled, kept };
}
