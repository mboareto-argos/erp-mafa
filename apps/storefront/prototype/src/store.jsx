import { cartSvc, orderSvc, delivery, CONFIG } from './services/index.js';
const { createContext, useContext, useReducer, useEffect, useState, useCallback, useRef } = React;
const KEY = 'mafa-prototipo-v1';
const load = () => { try { return JSON.parse(localStorage.getItem(KEY)) || {}; } catch { return {}; } };
const base = { cart: [], favs: [], compare: [], orders: [], profile: null, cep: '', logged: false, seq: 0, gift: null, reminders: [], dates: [], prefs: null, trials: {} };
const uid = () => Math.random().toString(36).slice(2, 9);
function reducer(s, a) {
  switch (a.t) {
    case 'add': { const i = s.cart.findIndex(l => l.kind === 'variant' && l.vid === a.vid); return i >= 0 ? { ...s, cart: s.cart.map((l, j) => j === i ? { ...l, qty: l.qty + (a.qty || 1) } : l) } : { ...s, cart: [...s.cart, { key: uid(), kind: 'variant', vid: a.vid, qty: a.qty || 1 }] }; }
    case 'addKit': return { ...s, cart: [...s.cart, { key: uid(), kind: 'kit', vids: a.vids, qty: 1 }] };
    case 'qty': return { ...s, cart: s.cart.map(l => l.key === a.key ? { ...l, qty: Math.max(1, Math.min(20, a.qty)) } : l) };
    case 'variant': { const other = s.cart.find(l => l.vid === a.vid && l.key !== a.key); const me = s.cart.find(l => l.key === a.key); return other ? { ...s, cart: s.cart.filter(l => l.key !== a.key).map(l => l.key === other.key ? { ...l, qty: l.qty + me.qty } : l) } : { ...s, cart: s.cart.map(l => l.key === a.key ? { ...l, vid: a.vid } : l) }; }
    case 'remove': return { ...s, cart: s.cart.filter(l => l.key !== a.key) };
    case 'restore': return { ...s, cart: [...s.cart, a.line] };
    case 'clear': return { ...s, cart: [] };
    case 'fav': return { ...s, favs: s.favs.includes(a.id) ? s.favs.filter(x => x !== a.id) : [...s.favs, a.id] };
    case 'cmp': return s.compare.includes(a.id) ? { ...s, compare: s.compare.filter(x => x !== a.id) } : s.compare.length >= 3 ? s : { ...s, compare: [...s.compare, a.id] };
    case 'cmpClear': return { ...s, compare: [] };
    case 'cep': return { ...s, cep: a.cep };
    case 'profile': return { ...s, profile: a.profile };
    case 'order': return { ...s, orders: [a.order, ...s.orders], seq: s.seq + 1, cart: [] };
    case 'status': return { ...s, orders: s.orders.map(o => o.code === a.code ? { ...o, status: a.status, history: [...o.history, [a.status, Date.now()]] } : o) };
    case 'login': return { ...s, logged: true, orders: s.orders.some(o => o.seed) ? s.orders : [...s.orders, ...orderSvc.seeds()], dates: s.dates.length ? s.dates : [{ id: 'd1', nome: 'Aniversário da minha mãe', dd: 14, mm: 3, para: 'F' }, { id: 'd2', nome: 'Aniversário de namoro', dd: 22, mm: 1, para: 'M' }] };
    case 'logout': return { ...s, logged: false };
    case 'gift': return { ...s, gift: a.gift };
    case 'trial': return { ...s, trials: { ...(s.trials || {}), [a.id]: { ...((s.trials || {})[a.id] || {}), ...a.patch, at: Date.now() } } };
    case 'remind': return { ...s, reminders: s.reminders.includes(a.id) ? s.reminders.filter(x => x !== a.id) : [...s.reminders, a.id] };
    case 'dateAdd': return { ...s, dates: [...s.dates, { id: uid(), ...a.date }] };
    case 'dateDel': return { ...s, dates: s.dates.filter(x => x.id !== a.id) };
    case 'prefs': return { ...s, prefs: { ...a.prefs, at: Date.now() } };
    case 'reset': return base;
    default: return s;
  }
}
const Ctx = createContext(null);
export const useStore = () => useContext(Ctx);
export function StoreProvider({ children }) {
  const [s, d] = useReducer(reducer, null, () => ({ ...base, ...load() }));
  const [toast, setToast] = useState(null), [drawer, setDrawer] = useState(null);
  const tm = useRef();
  useEffect(() => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch {} }, [s]);
  const say = useCallback((msg, action) => { clearTimeout(tm.current); setToast({ msg, action, k: uid() }); tm.current = setTimeout(() => setToast(null), 4500); }, []);
  const add = (vid, qty) => { d({ t: 'add', vid, qty }); setDrawer('bag'); };
  const fav = p => { const on = s.favs.includes(p.id); d({ t: 'fav', id: p.id }); say(on ? `${p.short} saiu dos favoritos` : `${p.short} guardado nos favoritos`, on ? ['Desfazer', () => d({ t: 'fav', id: p.id })] : ['Ver favoritos', 'favoritos']); };
  const cmp = p => { const on = s.compare.includes(p.id); if (!on && s.compare.length >= 3) return say('O comparador aceita até três fragrâncias. Remova uma para incluir outra.', ['Abrir comparador', 'comparar']); d({ t: 'cmp', id: p.id }); say(on ? `${p.short} saiu da comparação` : `${p.short} entrou na comparação`); };
  const cepInfo = s.cep ? delivery.check(s.cep) : null;
  const totals = cartSvc.totals(s.cart, cepInfo && cepInfo.ok ? CONFIG.entrega.frete : null);
  return <Ctx.Provider value={{ s, d, add, fav, cmp, say, toast, setToast, drawer, setDrawer, cepInfo, totals }}>{children}</Ctx.Provider>;
}
/* roteador por hash simples */
export const go = r => { if (('#' + r) === location.hash) return scrollTo(0, 0); location.hash = r; };
export function useRoute() {
  const get = () => location.hash.slice(1) || 'inicio'; const [r, set] = useState(get());
  useEffect(() => { const f = () => { set(get()); }; addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  return r;
}
