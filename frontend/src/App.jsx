import { useEffect, useState } from 'react';
import { api, getToken, setToken } from './api.js';
import Auth from './Auth.jsx';
import Chat from './Chat.jsx';
import { CartPanel, OrdersPanel } from './Panels.jsx';

export default function App() {
  const [user, setUser] = useState(null);
  const [ready, setReady] = useState(false);
  const [cart, setCart] = useState(null);
  const [latestOrder, setLatestOrder] = useState(null);

  useEffect(() => {
    if (!getToken()) { setReady(true); return; }
    api.me().then((r) => setUser(r.user)).catch(() => setToken(null)).finally(() => setReady(true));
  }, []);
  useEffect(() => { if (user) api.cart().then(setCart).catch(() => {}); }, [user]);

  if (!ready) return null;
  if (!user) return <Auth onAuthed={setUser} />;
  const p = user.profile;
  return (
    <div className="app">
      <header>
        <div className="brand"><span className="logo">🍜</span><b>Genie</b><span className="muted">by Twiggy</span></div>
        <div className="who">
          <span className="chip static">{p.diet === 'nonveg' ? 'non-veg' : p.diet}</span>
          {p.allergens.map((a) => <span key={a} className="chip static warn">no {a.replace('_', ' ')}</span>)}
          <span className="muted">{p.city} · ₹{p.budget}</span>
          <button className="ghost" onClick={() => { setToken(null); setUser(null); setCart(null); }}>Log out</button>
        </div>
      </header>
      <main>
        <Chat user={user} onCart={setCart} onOrder={setLatestOrder} />
        <aside><CartPanel cart={cart} /><OrdersPanel latest={latestOrder} /></aside>
      </main>
    </div>
  );
}
