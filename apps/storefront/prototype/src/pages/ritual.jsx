// Ritual em camadas: loção (base) + body splash ou spray (frescor) + perfume (assinatura).
import { useStore } from '../store.jsx';
import { catalog, affinity, brl, TYPES } from '../services/index.js';
import { A, Btn, Icon, Head } from '../components/ui.jsx';
const { useState, useEffect, useMemo } = React;
const LAYERS = [
  { k: 'locao', types: ['locao'], t: 'Base', d: 'A loção hidrata. Pele hidratada segura melhor o perfume.' },
  { k: 'corpo', types: ['splash', 'spray'], t: 'Frescor', d: 'O body splash ou o spray perfuma o corpo inteiro, de leve.' },
  { k: 'perfume', types: ['perfume'], t: 'Assinatura', d: 'O perfume, nos pontos de pulsação, dá a última palavra.' },
];
const layerOf = p => LAYERS.find(l => l.types.includes(p.type)).k;
function pick(anchor) {
  const sel = { locao: null, corpo: null, perfume: null }; if (!anchor) return sel;
  sel[layerOf(anchor)] = anchor.id;
  for (const L of LAYERS) if (!sel[L.k]) { const same = catalog.line(anchor).find(x => L.types.includes(x.type)); if (same) sel[L.k] = same.id; }
  return sel;
}
export default function Ritual({ id }) {
  const { add, setDrawer, say } = useStore(); const anchor0 = id && catalog.get(id);
  const [sel, setSel] = useState(() => pick(anchor0 || catalog.get('yara')));
  useEffect(() => { if (anchor0) setSel(pick(anchor0)); }, [id]);
  const chosen = LAYERS.map(L => sel[L.k] && catalog.get(sel[L.k])).filter(Boolean), ref = chosen[chosen.length - 1] || chosen[0];
  const opts = useMemo(() => Object.fromEntries(LAYERS.map(L => [L.k, catalog.ofType(...L.types).map(p => ({ p, a: ref ? Math.min(...chosen.filter(c => layerOf(c) !== L.k).map(c => affinity(p, c)).concat(100)) : 0 })).sort((x, y) => y.a - x.a)])), [sel]);
  const total = chosen.reduce((s, p) => s + p.variants[0].price, 0), lines = catalog.lines().filter(g => g.length > 1);
  const addAll = () => { chosen.forEach(p => add(p.variants[0].id)); setDrawer('bag'); };
  return <div className="rit">
    <section className="rit-h"><div className="khatam" /><div className="wrap rit-hg"><div><p className="over">Ritual em camadas</p><h1>Três camadas, um mesmo cheiro.</h1><p className="lede">Loção, body splash e perfume da mesma família fazem a fragrância durar mais e ficar mais rica. Monte o seu e veja o valor na hora.</p></div>
      <ol className="layers" aria-label="Seu ritual">{LAYERS.map((L, i) => { const p = sel[L.k] && catalog.get(sel[L.k]); return <li key={L.k} className={p ? 'on' : ''} style={{ '--i': i, '--c': p ? p.aura[1] : 'transparent' }}><span className="ly-n">{i + 1}</span>{p ? <img src={p.img.frasco} alt="" /> : <i className="ly-e" />}<span className="ly-t"><b>{L.t}</b><em>{p ? `${TYPES[p.type].l} ${p.short}` : 'Sem esta camada'}</em></span></li>; })}</ol></div></section>
    <div className="wrap page rit-b">
      <div className="rit-ready"><h2 className="sub">Rituais prontos, da mesma fragrância</h2><div className="ex">{lines.map(g => { const a = g.find(x => x.type === 'perfume') || g[0]; return <button key={a.linha} type="button" aria-pressed={g.some(x => Object.values(sel).includes(x.id)) && g.filter(x => Object.values(sel).includes(x.id)).length === Math.min(g.length, 3)} onClick={() => setSel(pick(a))}>{a.short} <em>({g.length + (g.includes(a) ? 0 : 1)} formatos)</em></button>; })}</div></div>
      {LAYERS.map((L, i) => <section key={L.k} className="rl"><header><span className="ly-n">{i + 1}</span><div><h2>{L.t}</h2><p>{L.d}</p></div><button type="button" className="lk" aria-pressed={!sel[L.k]} onClick={() => setSel({ ...sel, [L.k]: null })}>{sel[L.k] ? 'Pular esta camada' : 'Camada pulada'}</button></header>
        <div className="rl-o" role="radiogroup" aria-label={L.t}>{opts[L.k].map(({ p, a }) => { const on = sel[L.k] === p.id, same = chosen.some(c => c.linha === p.linha && c.id !== p.id); return <button key={p.id} type="button" role="radio" aria-checked={on} className={on ? 'on' : ''} onClick={() => setSel({ ...sel, [L.k]: on ? null : p.id })}><img src={p.img.frasco} alt="" loading="lazy" /><b>{p.short}</b><span>{TYPES[p.type].l} · {brl(p.variants[0].price)}</span>{chosen.length > (on ? 1 : 0) && <em className={same ? 'same' : ''}>{same ? 'Mesma fragrância' : `${a}% de afinidade`}</em>}</button>; })}</div></section>)}
      <p className="disc">A afinidade é uma estimativa do sistema a partir do perfil de cada fragrância. Itens da mesma linha compartilham a fragrância.</p>
    </div>
    <div className="kitb rit-f" role="region" aria-label="Resumo do ritual"><div className="kit-s">{chosen.map(p => <span key={p.id} className="ks"><img src={p.img.frasco} alt="" /></span>)}</div><p aria-live="polite">{chosen.length ? `${chosen.length} ${chosen.length === 1 ? 'item' : 'itens'} · sem desconto de kit` : 'Escolha ao menos uma camada'}<b>{brl(total)}</b></p><Btn kind="gold" disabled={!chosen.length} onClick={addAll}>Adicionar ritual à sacola</Btn></div>
  </div>;
}
