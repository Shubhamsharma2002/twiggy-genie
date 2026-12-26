import { useEffect, useRef, useState } from 'react';
import { chatStream } from './api.js';

const SUGGESTIONS = [
  'Order something spicy under ₹300 that arrives in 30 minutes',
  'A light lunch for two',
  'Show me desserts under ₹150',
  'Mujhe kuch chatpata chahiye, 250 ke andar',
];

const ICON = { search_restaurants: '🔎', get_menu: '📖', add_to_cart: '🛒', view_cart: '🧺', preview_order: '🧾', place_order: '✅', track_order: '📍', cancel_order: '✖️' };
const brief = (name, d) => {
  if (!d) return '…';
  if (d.error) return d.message || d.error;
  if (name === 'search_restaurants') return `${d.count} restaurant${d.count === 1 ? '' : 's'}`;
  if (name === 'get_menu') return `${d.dishes?.length ?? 0} dishes${d.unavailable_for_you?.length ? `, ${d.unavailable_for_you.length} blocked for you` : ''}`;
  if (name === 'preview_order') return `₹${d.total} · ETA ${d.eta_minutes} min`;
  if (name === 'place_order' || name === 'track_order' || name === 'cancel_order') return `${d.status}${d.total ? ` · ₹${d.total}` : ''}`;
  if (d.items) return `${d.items.length} item${d.items.length === 1 ? '' : 's'} · ₹${d.total}`;
  return 'done';
};

function ToolTrace({ t }) {
  const [open, setOpen] = useState(false);
  const state = !t.done ? 'run' : t.isError ? 'err' : 'ok';
  return (
    <div className={`tool ${state}`}>
      <button type="button" onClick={() => setOpen(!open)}>
        <span>{ICON[t.name] || '🔧'}</span><b>{t.name}</b>
        <span className="muted">{t.done ? brief(t.name, t.data) : 'running…'}</span>
        <span className="caret">{open ? '▾' : '▸'}</span>
      </button>
      {open && <pre>{JSON.stringify({ args: t.args, result: t.data }, null, 2)}</pre>}
    </div>
  );
}

export default function Chat({ user, onCart, onOrder }) {
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const conv = useRef(null);
  const end = useRef(null);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth', block: 'end' }); }, [msgs]);

  const patchLast = (fn) => setMsgs((m) => m.map((x, i) => (i === m.length - 1 ? fn(x) : x)));

  async function send(message) {
    const msg = (message ?? text).trim();
    if (!msg || busy) return;
    setText(''); setBusy(true);
    setMsgs((m) => [...m, { role: 'user', text: msg }, { role: 'assistant', text: '', tools: [] }]);
    try {
      await chatStream({
        message: msg, conversationId: conv.current,
        onEvent: (ev, d) => {
          if (ev === 'meta') conv.current = d.conversation_id;
          else if (ev === 'text') patchLast((a) => ({ ...a, text: a.text + d.delta }));
          else if (ev === 'tool_call') patchLast((a) => ({ ...a, tools: [...a.tools, { id: d.id, name: d.name, args: d.args, done: false }] }));
          else if (ev === 'tool_result') patchLast((a) => ({ ...a, tools: a.tools.map((t) => (t.id === d.id ? { ...t, done: true, isError: d.isError, data: d.data } : t)) }));
          else if (ev === 'cart') onCart(d);
          else if (ev === 'order') onOrder(d);
          else if (ev === 'error') patchLast((a) => ({ ...a, error: d.message }));
        },
      });
    } catch (e) { patchLast((a) => ({ ...a, error: e.message })); }
    setBusy(false);
  }

  return (
    <section className="card chat">
      <div className="msgs">
        {msgs.length === 0 && (
          <div className="empty">
            <h2>Hi {user.name.split(' ')[0]}, what are you craving?</h2>
            <p>I already know you are {user.profile.diet === 'nonveg' ? 'non-veg' : user.profile.diet}{user.profile.allergens.length ? `, allergic to ${user.profile.allergens.join(', ')}` : ''} and in {user.profile.city}.</p>
            <div className="chips">{SUGGESTIONS.map((s) => <button key={s} className="chip" onClick={() => send(s)}>{s}</button>)}</div>
          </div>
        )}
        {msgs.map((m, i) => (
          <div key={i} className={`msg ${m.role}`}>
            {m.role === 'assistant' && m.tools?.length > 0 && <div className="tools">{m.tools.map((t) => <ToolTrace key={t.id} t={t} />)}</div>}
            {(m.text || (m.role === 'assistant' && busy && i === msgs.length - 1 && !m.tools?.length)) && <div className="bubble">{m.text || <span className="dots"><i /><i /><i /></span>}</div>}
            {m.error && <div className="error">{m.error}</div>}
          </div>
        ))}
        <div ref={end} />
      </div>
      <form className="composer" onSubmit={(e) => { e.preventDefault(); send(); }}>
        <input value={text} onChange={(e) => setText(e.target.value)} placeholder="Ask for food…  e.g. “veg biryani under 250”" disabled={busy} autoFocus />
        <button className="primary" disabled={busy || !text.trim()}>Send</button>
      </form>
    </section>
  );
}
