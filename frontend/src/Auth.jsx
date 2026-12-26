import { useState } from 'react';
import { api, setToken } from './api.js';

const CITIES = ['Bengaluru', 'Mumbai', 'Delhi', 'Hyderabad', 'Pune', 'Chennai'];
const DIETS = [['veg', 'Vegetarian'], ['jain', 'Jain'], ['eggetarian', 'Eggetarian'], ['nonveg', 'Non-veg']];
const ALLERGENS = [['peanut', 'Peanut'], ['tree_nut', 'Tree nut'], ['dairy', 'Dairy'], ['gluten', 'Gluten'], ['soy', 'Soy'], ['egg', 'Egg'], ['shellfish', 'Shellfish']];

export default function Auth({ onAuthed }) {
  const [mode, setMode] = useState('signup');
  const [f, setF] = useState({ name: '', email: '', password: '', city: 'Bengaluru', diet: 'veg', budget: 500, allergens: [] });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((s) => ({ ...s, [k]: v }));
  const toggle = (a) => set('allergens', f.allergens.includes(a) ? f.allergens.filter((x) => x !== a) : [...f.allergens, a]);

  async function submit(e) {
    e.preventDefault(); setErr(''); setBusy(true);
    try {
      const res = mode === 'signup'
        ? await api.signup({ name: f.name, email: f.email, password: f.password, profile: { city: f.city, diet: f.diet, allergens: f.allergens, budget: Number(f.budget) } })
        : await api.login({ email: f.email, password: f.password });
      setToken(res.token); onAuthed(res.user);
    } catch (ex) { setErr(ex.message); } finally { setBusy(false); }
  }

  return (
    <div className="auth-wrap">
      <form className="card auth" onSubmit={submit}>
        <div className="brand"><span className="logo">🍜</span><div><h1>Genie</h1><p>Order food by just asking. Safely.</p></div></div>
        <div className="tabs">
          <button type="button" className={mode === 'signup' ? 'on' : ''} onClick={() => setMode('signup')}>Sign up</button>
          <button type="button" className={mode === 'login' ? 'on' : ''} onClick={() => setMode('login')}>Log in</button>
        </div>
        {mode === 'signup' && <label>Name<input required value={f.name} onChange={(e) => set('name', e.target.value)} /></label>}
        <label>Email<input required type="email" value={f.email} onChange={(e) => set('email', e.target.value)} /></label>
        <label>Password<input required type="password" minLength={8} value={f.password} onChange={(e) => set('password', e.target.value)} /></label>
        {mode === 'signup' && (
          <>
            <div className="row">
              <label>City<select value={f.city} onChange={(e) => set('city', e.target.value)}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select></label>
              <label>Diet<select value={f.diet} onChange={(e) => set('diet', e.target.value)}>{DIETS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
              <label>Budget ₹<input type="number" min="50" value={f.budget} onChange={(e) => set('budget', e.target.value)} /></label>
            </div>
            <div className="chips-label">Allergies</div>
            <div className="chips">{ALLERGENS.map(([v, l]) => <button type="button" key={v} className={`chip ${f.allergens.includes(v) ? 'on' : ''}`} onClick={() => toggle(v)}>{l}</button>)}</div>
          </>
        )}
        {err && <div className="error">{err}</div>}
        <button className="primary" disabled={busy}>{busy ? 'Please wait…' : mode === 'signup' ? 'Create account' : 'Log in'}</button>
      </form>
    </div>
  );
}
