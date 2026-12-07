// Calls Claude through the Claude Code CLI with the plan's OAuth token (CLAUDE_CODE_OAUTH_TOKEN).
// Pictures are passed as files in `cwd`; the model reads them with the Read tool.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const run = promisify(execFile);

export const HAIKU = 'claude-haiku-5-5', SONNET = 'claude-sonnet-5-5';
export const aiAvailable = () => !!process.env.CLAUDE_CODE_OAUTH_TOKEN;

export async function askJson(model, prompt, cwd, { turns = 20 } = {}) {
  const t0 = Date.now();
  const { stdout } = await run('claude', ['-p', prompt, '--model', model, '--output-format', 'json', '--allowedTools', 'Read', '--max-turns', String(turns)], { cwd, maxBuffer: 20e6, timeout: 420000, env: process.env });
  const res = JSON.parse(stdout);
  const m = String(res.result || '').match(/\{[\s\S]*\}/);
  if (!m) throw new Error('model không trả JSON');
  return { data: JSON.parse(m[0]), ms: Date.now() - t0, usd: res.total_cost_usd || 0, model };
}
