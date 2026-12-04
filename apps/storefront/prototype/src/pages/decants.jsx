// Decants: provar antes de decidir. Régua de volumes, kits prontos, lista com preço por ml e diário de prova.
import { useStore } from '../store.jsx';
import { catalog, brl, CONFIG, recommend, related, norm, SENSATIONS } from '../services/index.js';
import { GENDER } from '../data/catalog.js';
import { Head, Btn, A, Icon } from '../components/ui.jsx';
const { useState, useEffect, useRef } = React;
// Aproximações: 1 borrifada ≈ 0,1 ml; uso diário de 4 a 6 borrifadas.
const SPRAY = .1, sprays = ml => Math.round(ml / SPRAY), days = ml => [Math.round(ml / (6 * SPRAY)), Math.round(ml / (4 * SPRAY))];
const dec = (p, ml) => p.variants.find(v => v.type === 'decant' && v.ml === ml);
const perMl = v => v.price / v.ml;
function Ruler() {
  const R = [[5, 'Decant 5 ml'], [10, 'Decant 10 ml'], [100, 'Frasco 100 ml']];
  return <div className="rul" role="img" aria-label={R.map(([ml, l]) => `${l}: cerca de ${sprays(ml)} borrifadas, de ${days(ml)[0]} a ${days(ml)[1]} dias de uso diário`).join('. ')}>{R.map(([ml, l]) => <div key={ml} className="rul-i"><span className="rul-v" style={{ '--h': Math.sqrt(ml / 100) }}><i /></span><b>{l}</b><em>≈ {sprays(ml)} borrifadas</em><em>{ml < 100 ? `${days(ml)[0]} a ${days(ml)[1]} dias` : `${Math.round(days(ml)[0] / 30)} a ${Math.round(days(ml)[1] / 30)} meses`} de uso diário</em></div>)}</div>;
}
const KITS = s => {
  const ds = catalog.withDecant(), K = [
    ['procurados', 'Os mais procurados', 'Para começar pelo que mais sai.', ds.filter(p => p.tags.includes('procurado'))],
    ['doces', 'Doces e envolventes', 'Caramelo, baunilha e frutas.', ds.filter(p => p.dna.doce >= 8).sort((a, b) => b.dna.doce - a.dna.doce)],
    ['frescos', 'Frescos para o calor', 'Leves, para o dia e o verão.', ds.filter(p => p.dna.fresco >= 6).sort((a, b) => b.dna.fresco - a.dna.fresco)],
    ['masc', 'Masculinos de assinatura', 'Presença e fixação.', ds.filter(p => p.gender !== 'F' && p.dna.intenso >= 7)],
  ];
  if (s.profile) K.unshift(['perfil', 'Feito para o seu perfil', 'Montado com as respostas do consultor.', recommend(s.profile.a).map(r => r.p).filter(p => p.variants.some(v => v.type === 'decant'))]);
  return K.map(([id, t, d, ps]) => ({ id, t, d, ps: ps.slice(0, 4) })).filter(k => k.ps.length >= 3);
};
// Diário de prova: decants comprados (ou marcados) + impressões. Fica na conta e nesta página.
export function Diary({ compact }) {
  const { s, d, add, setDrawer, say } = useStore(); const fromOrders = s.orders.filter(o => o.status !== 'cancelado').flatMap(o => o.lines.flatMap(l => l.kind === 'kit' ? l.vids : [l.vid])).map(catalog.variant).filter(x => x && x.v.type === 'decant').map(x => x.p.id);
  const ids = [...new Set([...fromOrders, ...Object.keys(s.trials || {})])], [open, setOpen] = useState(null);
  if (!ids.length) return compact ? null : <p className="sm">Quando você comprar um decant, ele aparece aqui para você anotar o que achou depois de alguns dias de uso.</p>;
  const set = (id, k, v) => d({ t: 'trial', id, patch: { [k]: v } });
  return <ul className="dia">{ids.map(id => { const p = catalog.get(id), t = (s.trials || {})[id] || {}, full = p.variants[0], alt = t.nota === 'nao' ? related.similar(p, 6).find(x => x.dna.doce < p.dna.doce - 2 || x.dna.fresco > p.dna.fresco + 2 || x.family !== p.family) || related.similar(p)[0] : null, isOpen = open === id || !t.nota;
    return <li key={id} className={'dia-i' + (t.nota ? ' done ' + t.nota : '')}><div className="dia-h"><img src={p.img.frasco} alt="" /><div><b>{p.name}</b><span>{t.nota ? { amei: 'Você amou', gostei: 'Você gostou', nao: 'Não foi para você' }[t.nota] : 'Ainda sem anotação'}</span></div>{t.nota && <button type="button" className="lk" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : id)}>{isOpen ? 'Fechar' : 'Editar'}</button>}</div>
      {isOpen && <div className="dia-f"><fieldset><legend>Na sua pele</legend>{[['amei', 'Amei'], ['gostei', 'Gostei'], ['nao', 'Não é para mim']].map(([k, l]) => <button key={k} type="button" aria-pressed={t.nota === k} onClick={() => { set(id, 'nota', k); if (open === id) setOpen(null); }}>{l}</button>)}</fieldset><fieldset><legend>Quanto durou</legend>{[['pouco', 'Menos do que esperava'], ['ok', 'O esperado'], ['muito', 'Mais do que esperava']].map(([k, l]) => <button key={k} type="button" aria-pressed={t.dur === k} onClick={() => set(id, 'dur', k)}>{l}</button>)}</fieldset><label className="fld"><span>Anotação (opcional)</span><textarea id={'dia-' + id} rows="2" maxLength="200" value={t.obs || ''} placeholder="Ex.: ficou ótimo no frio, mas doce demais à noite" onChange={e => set(id, 'obs', e.target.value)} /></label></div>}
      {t.nota && !isOpen && <div className="dia-n">{t.nota === 'nao' ? alt && <><span>Que tal provar algo diferente?</span><A to={'produto-' + alt.id} className="dia-alt"><img src={alt.img.frasco} alt="" /><b>{alt.short}</b></A>{dec(alt, 5) && <Btn kind="line" onClick={() => { add(dec(alt, 5).id); }}>Provar {alt.short} · {brl(dec(alt, 5).price)}</Btn>}</> : <><span>{t.nota === 'amei' ? 'Pronto para o frasco?' : 'Quer usar mais um pouco antes de decidir?'}</span>{t.nota === 'amei' ? <Btn kind="gold" onClick={() => { add(full.id); }}>Levar {full.ml} ml · {brl(full.price)}</Btn> : <>{dec(p, 10) && <Btn kind="line" onClick={() => add(dec(p, 10).id)}>Decant de 10 ml · {brl(dec(p, 10).price)}</Btn>}<Btn kind="ghost" onClick={() => add(full.id)}>Frasco · {brl(full.price)}</Btn></>}</>}</div>}
    </li>; })}</ul>;
}
export default function Decants({ kit }) {
  const { s, add, d, say, setDrawer } = useStore(); const [ml, setMl] = useState(5), [g, setG] = useState(''), [sn, setSn] = useState(''), [q, setQ] = useState(''), [sel, setSel] = useState([]); const kitRef = useRef();
  useEffect(() => { if (kit && kitRef.current) kitRef.current.scrollIntoView({ block: 'start' }); }, [kit]);
  const ps = catalog.withDecant().filter(p => (!g || p.gender === g || (g !== 'U' && p.gender === 'U')) && (!sn || p.sens.includes(sn)) && (!q || norm(p.name + ' ' + p.brand + ' ' + p.line).includes(norm(q))) && dec(p, ml));
  const { min, max } = CONFIG.kit, total = sel.reduce((t, id) => t + catalog.variant(id).v.price, 0), kits = KITS(s);
  const tog = id => setSel(x => x.includes(id) ? x.filter(z => z !== id) : x.length >= max ? (say(`A coleção comporta até ${max} fragrâncias.`), x) : [...x, id]);
  const fill = k => { setSel(k.ps.map(p => dec(p, 5).id)); say(`${k.t}: ${k.ps.length} decants na sua coleção. Troque à vontade.`); kitRef.current?.scrollIntoView({ block: 'start', behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' }); };
  return <div className="decp">
    <section className="dc-h"><div className="wrap dc-hg"><div><p className="over">Decants</p><h1>Prove antes. Decida depois.</h1><p className="lede">Um decant é uma pequena porção do perfume original em frasco de 5 ou 10 ml. Dá para usar por alguns dias, em situações reais, antes de escolher o frasco.</p><ol className="dc-s"><li><b>Escolha</b>avulso ou numa coleção de 3 a 6</li><li><b>Use</b>no trabalho, à noite, no calor e no frio</li><li><b>Anote</b>no diário de prova e decida com calma</li></ol></div><Ruler /></div></section>
    <div className="wrap page">
      {Object.keys(s.trials || {}).length + s.orders.length > 0 && <section className="dc-dia"><h2 className="sub">Seu diário de prova</h2><Diary compact /></section>}
      <section ref={kitRef} className="dc-k"><div className="two-h"><h2>Coleções prontas</h2><p className="lede">Um ponto de partida. Toque para colocar na sua coleção e troque o que quiser.</p></div>
        <div className="dk-g">{kits.map(k => <article key={k.id} className={k.id === 'perfil' ? 'pf' : ''}><div className="dk-b" aria-hidden="true">{k.ps.map(p => <img key={p.id} src={p.img.frasco} alt="" loading="lazy" />)}</div><h3>{k.t}</h3><p className="sm">{k.d}</p><p className="dk-n">{k.ps.map(p => p.short).join(' · ')}</p><p className="dk-p">{k.ps.length} × 5 ml · {brl(k.ps.reduce((t, p) => t + dec(p, 5).price, 0))}</p><Btn kind={k.id === 'perfil' ? 'gold' : 'line'} onClick={() => fill(k)}>Usar esta coleção</Btn></article>)}</div>
        <p className="concept"><b>Conceito em validação.</b> As coleções somam o preço dos decants, sem desconto.</p></section>
      <section><h2 className="sub">Todos os decants</h2>
        <div className="dc-f"><label className="nl"><span className="sr">Buscar decant</span><Icon n="search" /><input id="dc-q" value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por nome ou marca" /></label>
          <div className="bar"><div className="seg" role="group" aria-label="Volume">{[5, 10].map(x => <button key={x} type="button" aria-pressed={ml === x} onClick={() => setMl(x)}>{x} ml</button>)}</div><div className="seg" role="group" aria-label="Para quem">{[['', 'Todos'], ['F', 'Feminino'], ['M', 'Masculino'], ['U', 'Compartilhável']].map(([x, l]) => <button key={x} type="button" aria-pressed={g === x} onClick={() => setG(x)}>{l}</button>)}</div></div>
          <div className="ex" role="group" aria-label="Sensação">{[['', 'Todas as sensações'], ...SENSATIONS.map(x => [x.id, x.t])].map(([k, l]) => <button key={l} type="button" aria-pressed={sn === k} onClick={() => setSn(k)}>{l}</button>)}</div></div>
        <p className="sm" role="status">{ps.length} {ps.length === 1 ? 'decant' : 'decants'} de {ml} ml</p>
        <ul className="dl-g">{ps.map(p => { const v = dec(p, ml), on = sel.includes(v.id), f = p.variants[0], tried = (s.trials || {})[p.id]; return <li key={p.id} className={on ? 'on' : ''}><span className={'vial m' + ml} style={{ '--c': p.aura[1] }} aria-hidden="true"><i /></span><img src={p.img.frasco} alt="" loading="lazy" /><div><A to={'produto-' + p.id}><b>{p.short}</b></A><span>{p.line}</span><em>{v.ml} ml · {brl(v.price)}{tried?.nota && <i className="tr"> · no seu diário</i>}</em><small>{brl(perMl(v))}/ml no decant · {brl(perMl(f))}/ml no frasco</small></div><div className="dl-a"><Btn kind="line" onClick={() => add(v.id)}>Adicionar</Btn><button type="button" className={'lk' + (on ? ' on' : '')} aria-pressed={on} onClick={() => tog(v.id)}>{on ? 'Na coleção' : 'Pôr na coleção'}</button></div></li>; })}</ul>
        <p className="disc">Os frascos ao lado representam o volume; não são fotos da embalagem do decant. O decant custa mais por ml que o frasco, porque inclui o fracionamento e a embalagem. Preços demonstrativos.</p></section>
    </div>
    {sel.length > 0 && <div className="kitb" role="region" aria-label="Sua coleção"><div className="kit-s">{Array.from({ length: max }, (_, i) => { const x = sel[i] && catalog.variant(sel[i]); return x ? <button key={i} type="button" aria-label={`Remover ${x.p.short} ${x.v.ml} ml`} onClick={() => tog(sel[i])}><img src={x.p.img.frasco} alt="" /><em>{x.v.ml}</em></button> : <i key={i} className={i < min ? 'rq' : ''} />; })}</div><p aria-live="polite">{sel.length < min ? `Sua coleção: escolha ${sel.length ? 'mais ' + (min - sel.length) : 'ao menos ' + min}` : `Sua coleção: ${sel.length} decants`}<b>{brl(total)}</b></p><Btn kind="gold" disabled={sel.length < min} onClick={() => { d({ t: 'addKit', vids: sel }); setSel([]); setDrawer('bag'); }}>Adicionar coleção</Btn></div>}
  </div>;
}
