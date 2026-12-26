import { useEffect, useState } from 'react';
import { api } from './api.js';

export function CartPanel({ cart }) {
  const items = cart?.items || [];
  return (
    <section className="card panel">
      <h3>Your cart {cart?.restaurant && <span className="muted">· {cart.restaurant.name}</span>}</h3>
      {items.length === 0 ? <p className="muted">Nothing yet. Ask Genie for something tasty.</p> : (
        <>
          <ul className="lines">
            {items.map((i) => (
              <li key={i.dish_id}>
                <div><b>{i.quantity}×</b> {i.name}<div className="muted small">{i.veg_type === 'veg' ? '🟢 veg' : i.veg_type === 'egg' ? '🟡 egg' : '🔴 non-veg'} · spice {i.spice_level}</div></div>
                <span>₹{i.line_total}</span>
              </li>
            ))}
          </ul>
          <div className="totals">
            <div><span>Subtotal</span><span>₹{cart.subtotal}</span></div>
            <div><span>Delivery</span><span>{cart.delivery_fee ? `₹${cart.delivery_fee}` : 'Free'}</span></div>
            <div className="grand"><span>Total</span><span>₹{cart.total}</span></div>
            <div className="muted small">ETA ~{cart.eta_minutes} min · to {cart.delivery_address}</div>
            {cart.over_budget && <div className="warn">Over your ₹{cart.budget} budget</div>}
            {cart.warnings?.map((w) => <div key={w} className="warn">{w}</div>)}
          </div>
        </>
      )}
    </section>
  );
}

const STEPS = ['PLACED', 'ACCEPTED', 'PREPARING', 'OUT_FOR_DELIVERY', 'DELIVERED'];
const LABEL = { PLACED: 'Placed', ACCEPTED: 'Accepted', PREPARING: 'Preparing', OUT_FOR_DELIVERY: 'On the way', DELIVERED: 'Delivered', CANCELLED: 'Cancelled' };

function OrderCard({ order, onChange }) {
  const idx = STEPS.indexOf(order.status);
  const [busy, setBusy] = useState(false);
  async function cancel() {
    setBusy(true);
    try { onChange(await api.cancel(order.id)); } catch (e) { alert(e.message); } finally { setBusy(false); }
  }
  return (
    <div className="order">
      <div className="order-head"><b>{order.restaurant.name}</b><span className={`pill ${order.status.toLowerCase()}`}>{LABEL[order.status]}</span></div>
      <div className="muted small">{order.items.map((i) => `${i.quantity}× ${i.name}`).join(', ')} · ₹{order.total}</div>
      {order.status === 'CANCELLED' ? null : (
        <div className="steps">{STEPS.map((s, i) => <div key={s} className={`step ${i <= idx ? 'done' : ''}`}><i /><span>{LABEL[s]}</span></div>)}</div>
      )}
      {!['DELIVERED', 'CANCELLED'].includes(order.status) && <div className="muted small">Arriving in ~{order.minutes_remaining} min</div>}
      {order.can_cancel && <button className="ghost" disabled={busy} onClick={cancel}>Cancel order</button>}
    </div>
  );
}

export function OrdersPanel({ latest }) {
  const [orders, setOrders] = useState([]);
  useEffect(() => { api.orders().then((r) => setOrders(r.orders)).catch(() => {}); }, []);
  useEffect(() => { if (latest) setOrders((o) => [latest, ...o.filter((x) => x.id !== latest.id)]); }, [latest]);

  // Poll active orders: the server's simulator advances their status over time.
  useEffect(() => {
    const active = orders.filter((o) => !['DELIVERED', 'CANCELLED'].includes(o.status));
    if (!active.length) return undefined;
    const t = setInterval(async () => {
      for (const o of active) {
        try { const fresh = await api.order(o.id); setOrders((all) => all.map((x) => (x.id === fresh.id ? fresh : x))); } catch { /* ignore */ }
      }
    }, 3000);
    return () => clearInterval(t);
  }, [orders]);

  const replace = (o) => setOrders((all) => all.map((x) => (x.id === o.id ? o : x)));
  return (
    <section className="card panel">
      <h3>Orders</h3>
      {orders.length === 0 ? <p className="muted">No orders yet.</p> : orders.slice(0, 4).map((o) => <OrderCard key={o.id} order={o} onChange={replace} />)}
    </section>
  );
}
