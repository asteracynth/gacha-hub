// Short Vietnamese summaries (2–3 sentences) of each event, shown when an event is opened.
// Haiku in batches; every summary is checked (Vietnamese, length, sentence count); a failing batch
// goes to Sonnet. Cached by event id + text hash, so each event is summarised once.
import { createHash } from 'node:crypto';
import { tmpdir } from 'node:os';
import { askJson, HAIKU, SONNET } from './claude.mjs';

const PROMPT = list => `Tóm tắt từng sự kiện game dưới đây bằng tiếng Việt, mỗi sự kiện 2–3 câu ngắn: sự kiện là gì, cách tham gia, phần thưởng chính. Giọng trung tính, không xưng hô, không thêm thông tin không có trong bài, không nhắc ngày giờ.
Trả về DUY NHẤT JSON: {"summaries":{"<id>":"<tóm tắt>"}}

${list.map(x => `### id: ${x.id}\nTên: ${x.title}\n${x.text.slice(0, 3500)}`).join('\n\n')}`;

const good = s => typeof s === 'string' && s.length >= 40 && s.length <= 450 && /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(s) && (s.match(/[.!?](\s|$)/g) || []).length <= 4;

export async function summarize(entries, cache, { max = 30 } = {}) {
  const key = e => `sum:${e.id}:${createHash('sha1').update(e.text).digest('hex').slice(0, 10)}`;
  const out = {}, todo = [];
  for (const e of entries) { const c = cache[key(e)]; if (c) out[e.id] = c; else if (e.text && e.text.length > 80) todo.push(e); }
  let done = 0, sonnet = 0, failed = 0;
  for (let k = 0; k < Math.min(todo.length, max); k += 8) {
    const batch = todo.slice(k, Math.min(k + 8, max));
    let res = null;
    for (const model of [HAIKU, SONNET]) {
      try {
        const { data } = await askJson(model, PROMPT(batch), tmpdir());
        const sums = data.summaries || {};
        if (batch.every(e => good(sums[e.id]))) { res = sums; if (model === SONNET) sonnet++; break; }
        // keep what passed, retry only the rest with the next model
        for (const e of batch) if (good(sums[e.id])) { out[e.id] = cache[key(e)] = sums[e.id].trim(); done++; }
        batch.splice(0, batch.length, ...batch.filter(e => !out[e.id]));
        if (!batch.length) break;
      } catch {}
    }
    if (res) for (const e of batch) { out[e.id] = cache[key(e)] = res[e.id].trim(); done++; }
    else failed += batch.filter(e => !out[e.id]).length;
  }
  return { summaries: out, done, sonnet, failed, waiting: Math.max(0, todo.length - max) };
}

const NEWS_PROMPT = list => `Tóm tắt từng tin game dưới đây bằng tiếng Việt, mỗi tin 1–2 câu ngắn gọn: nội dung chính hoặc điểm nổi bật của bài viết. Giọng trung tính, không xưng hô, không bịa thêm thông tin ngoài bài.
Trả về DUY NHẤT JSON: {"summaries":{"<id>":"<tóm tắt>"}}

${list.map(x => `### id: ${x.id}\nTiêu đề: ${x.title}\n${String(x.text || '').slice(0, 2000)}`).join('\n\n')}`;

const goodNews = s => typeof s === 'string' && s.trim().length >= 20 && s.trim().length <= 320 && /[àáảãạăắằẳẵặâấầẩẫậđèéẻẽẹêếềểễệìíỉĩịòóỏõọôốồổỗộơớờởỡợùúủũụưứừửữựỳýỷỹỵ]/i.test(s) && (s.trim().match(/[.!?](\s|$)/g) || []).length <= 3;

export async function summarizeNews(entries, cache, { max = 8, ask = askJson } = {}) {
  const key = e => `news:${e.id}`;
  const out = {}, todo = [];
  for (const e of entries) {
    if (!e || !e.id) continue;
    const c = cache[key(e)];
    if (c) out[e.id] = c;
    else if ((e.text && e.text.length >= 25) || (e.title && e.title.length >= 15)) todo.push(e);
  }
  let done = 0, failed = 0;
  for (let k = 0; k < Math.min(todo.length, max); k += 8) {
    const batch = todo.slice(k, Math.min(k + 8, max));
    try {
      const { data } = await ask(HAIKU, NEWS_PROMPT(batch), tmpdir());
      const sums = data?.summaries || {};
      for (const e of batch) {
        if (goodNews(sums[e.id])) {
          out[e.id] = cache[key(e)] = sums[e.id].trim();
          done++;
        } else {
          failed++;
        }
      }
    } catch {
      failed += batch.length;
    }
  }
  return { summaries: out, done, failed, waiting: Math.max(0, todo.length - max) };
}
