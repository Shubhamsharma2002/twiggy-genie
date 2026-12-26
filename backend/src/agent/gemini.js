import { GoogleGenAI } from '@google/genai';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// Gemini says how long to wait ("Please retry in 17.9s" / retryDelay "17s"); obey it instead of guessing.
export const retryDelayMs = (e) => {
  const msg = String(e?.message ?? '');
  const m = /retry in ([\d.]+)\s*s/i.exec(msg) || /retryDelay\\?"\s*:\s*\\?"(\d+(?:\.\d+)?)s/i.exec(msg);
  return m ? Math.min(Math.ceil(parseFloat(m[1]) * 1000) + 500, 65000) : null;
};
export const dailyQuotaExhausted = (e) => /PerDay|per day/i.test(String(e?.message ?? ''));
const retryable = (e) => !dailyQuotaExhausted(e) && ([429, 500, 502, 503, 504].includes(Number(e?.status ?? e?.code)) || /overloaded|unavailable|rate|quota|RESOURCE_EXHAUSTED/i.test(String(e?.message)));

// Neutral history -> Gemini contents. Model turns are replayed from `raw` so thought signatures survive.
export function toContents(history) {
  const out = [];
  for (const m of history) {
    if (m.role === 'user') out.push({ role: 'user', parts: [{ text: m.text }] });
    else if (m.role === 'model') {
      if (m.raw) out.push(m.raw);
      else {
        const parts = [];
        if (m.text) parts.push({ text: m.text });
        for (const c of m.toolCalls || []) parts.push({ functionCall: { name: c.name, args: c.args || {} } });
        out.push({ role: 'model', parts });
      }
    } else if (m.role === 'tool') {
      out.push({ role: 'user', parts: m.results.map((r) => ({ functionResponse: { name: r.name, response: r.isError ? { error: r.response } : { output: r.response } } })) });
    }
  }
  return out;
}

export class GeminiLlm {
  constructor({ apiKey, model, maxRetries = 6, minIntervalMs = 0 }) {
    if (!apiKey) throw new Error('GEMINI_API_KEY is not set. Create one at https://aistudio.google.com/apikey and put it in backend/.env');
    this.ai = new GoogleGenAI({ apiKey });
    this.model = model;
    this.maxRetries = maxRetries;
    this.minIntervalMs = minIntervalMs; // spacing between requests, to stay under a requests-per-minute quota
    this.nextSlot = 0;
  }

  async pace() {
    if (!this.minIntervalMs) return;
    const now = Date.now();
    const wait = Math.max(0, this.nextSlot - now);
    this.nextSlot = Math.max(now, this.nextSlot) + this.minIntervalMs;
    if (wait) await sleep(wait);
  }

  async generate({ system, history, tools, onText, toolsEnabled = true }) {
    const params = {
      model: this.model,
      contents: toContents(history),
      config: { systemInstruction: system, temperature: 0.2, tools: [{ functionDeclarations: tools }], ...(toolsEnabled ? {} : { toolConfig: { functionCallingConfig: { mode: 'NONE' } } }) },
    };
    for (let attempt = 0; ; attempt++) {
      let emitted = false;
      try {
        await this.pace();
        const stream = await this.ai.models.generateContentStream(params);
        let text = ''; const toolCalls = []; const rawParts = []; let usage = {};
        for await (const chunk of stream) {
          const parts = chunk.candidates?.[0]?.content?.parts ?? [];
          for (const part of parts) {
            rawParts.push(part);
            if (part.functionCall) toolCalls.push({ id: part.functionCall.id, name: part.functionCall.name, args: part.functionCall.args || {} });
            else if (part.text && !part.thought) { text += part.text; emitted = true; onText?.(part.text); }
          }
          if (chunk.usageMetadata) usage = { input: chunk.usageMetadata.promptTokenCount ?? 0, output: (chunk.usageMetadata.candidatesTokenCount ?? 0) + (chunk.usageMetadata.thoughtsTokenCount ?? 0) };
        }
        return { text, toolCalls, usage, raw: { role: 'model', parts: rawParts } };
      } catch (e) {
        // Retry only if nothing was streamed to the user yet (otherwise the reply would duplicate).
        if (!retryable(e) || emitted || attempt >= this.maxRetries) throw e;
        await sleep(retryDelayMs(e) ?? Math.min(2000 * 2 ** attempt, 30000) + Math.random() * 300);
      }
    }
  }
}