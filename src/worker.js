// Cloudflare Worker: giữ API key Gemini, web gọi POST /ask
// Biến môi trường (Settings → Variables):
//   GEMINI_API_KEY  (Secret)  – key lấy từ Google AI Studio
//   GEMINI_MODEL              – tên model Flash hiện hành trong AI Studio; đổi model chỉ cần sửa biến này
//   ALLOWED_ORIGIN            – địa chỉ web (Workers), vd https://ae-lab.<ten>.workers.dev
//   (ai-instruct.md được đọc thẳng từ thư mục public cùng Worker, không cần INSTRUCT_URL)
//   DAILY_LIMIT               – số câu tối đa mỗi IP mỗi ngày (mặc định 40)

import { DurableObject } from 'cloudflare:workers';

const PER_MINUTE = 20;   // số lần gọi tối đa mỗi IP trong một phút
let instructCache = { text: '', at: 0 };

// Mỗi IP có đúng một object nên mọi instance Worker dùng chung một số đếm
export class AskCounter extends DurableObject {
  async hit(perMinute, perDay) {
    const now = new Date();
    const day = now.toISOString().slice(0, 10);   // sang ngày mới lúc 00:00 UTC
    const minute = Math.floor(now.getTime() / 60000);
    let s = await this.ctx.storage.get('s');
    if (!s || s.day !== day) s = { day, n: 0, minute, m: 0 };
    if (s.minute !== minute) { s.minute = minute; s.m = 0; }
    if (s.n >= perDay) return 'day';
    if (s.m >= perMinute) return 'rate';
    s.n++; s.m++;
    await this.ctx.storage.put('s', s);
    return 'ok';
  }
}

async function getInstruct(env, origin) {
  if (instructCache.text && Date.now() - instructCache.at < 10 * 60 * 1000) return instructCache.text;
  const r = await env.ASSETS.fetch(new Request(origin + '/ai-instruct.md'));
  if (!r.ok) throw new Error('Không tải được ai-instruct.md');
  instructCache = { text: await r.text(), at: Date.now() };
  return instructCache.text;
}

function cors(env, extra = {}) {
  return {
    'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || '*',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    ...extra
  };
}
const json = (env, body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: cors(env, { 'Content-Type': 'application/json; charset=utf-8' }) });

export default {
  async fetch(req, env) {
    try { return await handle(req, env); }
    catch (e) { return json(env, { error: 'internal', message: 'Trợ lý đang gặp lỗi, thử lại sau ít phút.' }, 500); }
  }
};

async function handle(req, env) {
  {
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    const url = new URL(req.url);
    if (url.pathname !== '/ask') return json(env, { error: 'not_found' }, 404);
    if (req.method !== 'POST') return json(env, { error: 'method_not_allowed' }, 405);

    const origin = req.headers.get('Origin') || '';
    if (!env.ALLOWED_ORIGIN || origin !== env.ALLOWED_ORIGIN) return json(env, { error: 'forbidden' }, 403);   // thiếu biến cấu hình thì từ chối (fail-closed)

    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';

    // Giới hạn theo IP (mỗi phút và mỗi ngày), đếm trong Durable Object. Đếm lỗi thì không gọi Gemini.
    const lim = Number.isFinite(+env.DAILY_LIMIT) && env.DAILY_LIMIT !== '' && env.DAILY_LIMIT != null ? +env.DAILY_LIMIT : 40;
    const verdict = await env.ASK_COUNTER.getByName(ip).hit(PER_MINUTE, lim);
    if (verdict === 'rate') return json(env, { error: 'rate_limit', message: 'Bạn hỏi nhanh quá, đợi khoảng 1 phút rồi thử lại nhé.' }, 429);
    if (verdict !== 'ok') return json(env, { error: 'limit', message: 'Hôm nay bạn hỏi nhiều quá rồi, mai quay lại nhé.' }, 429);

    if (+(req.headers.get('Content-Length') || 0) > 100000) return json(env, { error: 'too_large' }, 413);
    let body;
    try { const raw = await req.text(); if (raw.length > 100000) return json(env, { error: 'too_large' }, 413); body = JSON.parse(raw); } catch { return json(env, { error: 'bad_json' }, 400); }
    if (!body || typeof body !== 'object' || Array.isArray(body)) return json(env, { error: 'bad_request' }, 400);
    const message = String(body.message || '').slice(0, 800);
    if (!message.trim()) return json(env, { error: 'bad_request' }, 400);
    const form = JSON.stringify(body.form || {}).slice(0, 2000);
    const state = body.state ? JSON.stringify(body.state).slice(0, 30000) : '(chưa có kết quả)';
    // Vài lượt trước để hỏi nối tiếp; Gemini cần xen kẽ user/model, bắt đầu bằng user
    const hist = (Array.isArray(body.history) ? body.history : []).slice(-6)
      .map(h => ({ role: h && h.role === 'ai' ? 'model' : 'user', parts: [{ text: String((h && h.text) || '').slice(0, 600) }] }))
      .filter(h => h.parts[0].text);
    while (hist.length && hist[0].role !== 'user') hist.shift();

    const system = await getInstruct(env, url.origin);
    const prompt = `FORM: ${form}\nSTATE: ${state}\nUSER: ${message}`;
    const callGemini = () => fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`,
      {
        method: 'POST',
        signal: AbortSignal.timeout(25000),
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [...hist, { role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 900, responseMimeType: 'application/json' }
        })
      }
    );
    let r;
    try { r = await callGemini(); if (r.status === 503) { await new Promise(res => setTimeout(res, 800)); r = await callGemini(); } }
    catch { return json(env, { error: 'upstream', message: 'Trợ lý phản hồi quá lâu, thử lại sau ít phút.' }, 504); }
    if (r.status === 429) return json(env, { error: 'busy', message: 'Trợ lý đang hết lượt miễn phí, thử lại sau ít phút.' }, 429);
    if (!r.ok) { return json(env, { error: 'upstream', status: r.status, message: r.status === 503 ? 'Máy chủ AI đang quá tải, thử lại sau ít phút.' : 'Trợ lý đang lỗi (' + r.status + '), thử lại sau ít phút.' }, 502); }
    let data;
    try { data = await r.json(); } catch { return json(env, { error: 'upstream', message: 'Trợ lý trả dữ liệu lỗi, thử lại.' }, 502); }
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    try { return json(env, { result: JSON.parse(text) }); }
    catch { return json(env, { result: { intent: 'chat', reply: text.slice(0, 800), fields: {}, assumptions: [], question: null } }); }
  }
}
