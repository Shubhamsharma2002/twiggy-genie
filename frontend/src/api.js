const BASE = import.meta.env.VITE_API_URL || '';
const KEY = 'twiggy_token';

export const getToken = () => { try { return localStorage.getItem(KEY); } catch { return null; } };
export const setToken = (t) => { try { t ? localStorage.setItem(KEY, t) : localStorage.removeItem(KEY); } catch { /* private mode */ } };

async function req(path, { method = 'GET', body } = {}) {
  const token = getToken();
  const r = await fetch(BASE + path, {
    method,
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw Object.assign(new Error(data.message || 'Request failed'), { status: r.status, data });
  return data;
}

export const api = {
  signup: (b) => req('/api/auth/signup', { method: 'POST', body: b }),
  login: (b) => req('/api/auth/login', { method: 'POST', body: b }),
  me: () => req('/api/me'),
  cart: () => req('/api/cart'),
  orders: () => req('/api/orders'),
  order: (id) => req(`/api/orders/${id}`),
  cancel: (id) => req(`/api/orders/${id}/cancel`, { method: 'POST' }),
};

// POST + Server-Sent Events over fetch (EventSource cannot send a body or an Authorization header).
export async function chatStream({ message, conversationId, onEvent, signal }) {
  const r = await fetch(`${BASE}/api/genie/chat`, {
    method: 'POST',
    signal,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${getToken()}` },
    body: JSON.stringify({ message, ...(conversationId ? { conversation_id: conversationId } : {}) }),
  });
  if (!r.ok) { const d = await r.json().catch(() => ({})); throw new Error(d.message || `Chat failed (${r.status})`); }
  const reader = r.body.getReader();
  const dec = new TextDecoder();
  let buf = '';
  for (;;) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += dec.decode(value, { stream: true });
    let i;
    while ((i = buf.indexOf('\n\n')) >= 0) {
      const block = buf.slice(0, i); buf = buf.slice(i + 2);
      const ev = /^event: (.+)$/m.exec(block)?.[1];
      const data = /^data: (.+)$/m.exec(block)?.[1];
      if (ev && data) onEvent(ev, JSON.parse(data));
    }
  }
}
