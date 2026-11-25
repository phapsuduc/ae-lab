// Cloudflare Worker: giữ API key Gemini, web gọi POST /ask
// Biến môi trường (Settings → Variables):
//   GEMINI_API_KEY  (Secret)  – key lấy từ Google AI Studio
//   GEMINI_MODEL              – tên model Flash hiện hành trong AI Studio; đổi model chỉ cần sửa biến này
//   ALLOWED_ORIGIN            – địa chỉ web Firebase, vd https://ae-lab.<ten>.workers.dev
//   (ai-instruct.md được đọc thẳng từ thư mục public cùng Worker, không cần INSTRUCT_URL)
//   DAILY_LIMIT               – số câu tối đa mỗi IP mỗi ngày (mặc định 40)

const hits = new Map(); // đếm tạm theo IP (theo từng instance, đủ chặn spam cơ bản)
let instructCache = { text: '', at: 0 };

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
    if (req.method === 'OPTIONS') return new Response(null, { headers: cors(env) });
    const url = new URL(req.url);
    if (req.method !== 'POST' || url.pathname !== '/ask') return json(env, { error: 'not_found' }, 404);

    const origin = req.headers.get('Origin') || '';
    if (env.ALLOWED_ORIGIN && origin !== env.ALLOWED_ORIGIN) return json(env, { error: 'forbidden' }, 403);

    // Giới hạn mỗi IP mỗi ngày
    const ip = req.headers.get('CF-Connecting-IP') || 'unknown';
    const day = new Date().toISOString().slice(0, 10);
    const k = ip + '|' + day;
    const n = (hits.get(k) || 0) + 1;
    hits.set(k, n);
    if (n > (+env.DAILY_LIMIT || 40)) return json(env, { error: 'limit', message: 'Hôm nay bạn hỏi nhiều quá rồi, mai quay lại nhé.' }, 429);

    let body;
    try { body = await req.json(); } catch { return json(env, { error: 'bad_json' }, 400); }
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
    const r = await fetch(
      `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(env.GEMINI_MODEL)}:generateContent`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': env.GEMINI_API_KEY },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: system }] },
          contents: [...hist, { role: 'user', parts: [{ text: prompt }] }],
          generationConfig: { temperature: 0.2, maxOutputTokens: 900, responseMimeType: 'application/json' }
        })
      }
    );
    if (r.status === 429) return json(env, { error: 'busy', message: 'Trợ lý đang hết lượt miễn phí, thử lại sau ít phút.' }, 429);
    if (!r.ok) { const d = (await r.text()).slice(0, 300); return json(env, { error: 'upstream', status: r.status, detail: d }, 502); }
    const data = await r.json();
    const text = data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('') || '';
    try { return json(env, { result: JSON.parse(text) }); }
    catch { return json(env, { result: { intent: 'chat', reply: text.slice(0, 800), fields: {}, assumptions: [], question: null } }); }
  }
};
