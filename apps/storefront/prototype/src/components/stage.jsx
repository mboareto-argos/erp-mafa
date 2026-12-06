// Palco olfativo: frasco + ingredientes + Rastro + Arco do Tempo (curva derivada do logotipo).
import { noteOf } from '../data/notes.js';
import { Ingredient } from './ingredients.jsx';
import { Rastro, reduced } from './rastro.jsx';
import { mix } from './ingredients.jsx';
const { useState, useRef, useEffect } = React;
const K = ['saida', 'coracao', 'fundo'];
export const PH = [['Saída', 'Primeiras impressões', '0 a 20 min'], ['Coração', 'O desenvolvimento', '20 min a 3 h'], ['Fundo', 'A assinatura que permanece', '3 h em diante']];
const POS = [[14, 24, 1.25], [84, 20, 1], [10, 64, .9], [88, 60, 1.2], [74, 84, .75]], POSH = [[9, 22, 1.15], [84, 14, 1], [7, 64, .9], [87, 44, .95], [70, 90, .7]], POSM = [[13, 20, 1], [86, 24, .95], [12, 60, .9], [88, 58, 1], [80, 82, .7]];
export const phaseOf = t => t < 20 ? 0 : t < 60 ? 1 : 2;
export const SEG = [20, 180, 480];
const fm = m => m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h`;
export const phLabels = (s = SEG) => [`0 a ${fm(s[0])}`, `${fm(s[0])} a ${fm(s[1])}`, `${fm(s[1])} em diante`];
export const timeLabel = (t, s = SEG) => { const m = t < 20 ? s[0] * t / 20 : t < 60 ? s[0] + (s[1] - s[0]) * (t - 20) / 40 : s[1] + (s[2] - s[1]) * (t - 60) / 40; return m < 60 ? `${Math.round(m)} min` : `${Math.floor(m / 60)} h${Math.round(m % 60) >= 15 ? ' ' + Math.floor(m % 60 / 15) * 15 : ''}`; };
// Rastro pelo perfil, em escala moderada: frescor = altura, projeção = alcance, doçura + intensidade = densidade.
// Ao longo do tempo a nuvem baixa, encolhe e fica mais densa perto da pele.
const PHM = [{ r: 1.25, s: 1, d: .85 }, { r: 1, s: 1.08, d: 1 }, { r: .62, s: .78, d: 1.12 }];
export function rastroRead(p, ph) { const m = PHM[ph], f = p.dna.fresco / 10, pr = (p.proj - 1) / 3, dn = Math.min(1, (p.dna.doce * .6 + p.dna.intenso * .4) / 10 * m.d);
  const rise = (.12 + f * .32) * m.r, spread = (.1 + pr * .3) * m.s, lv = v => Math.max(1, Math.min(5, Math.round(v)));
  return { rise, spread, dn, f, lv: [lv(1 + (rise - .07) / .48 * 4), lv(1 + (spread - .07) / .36 * 4), lv(1 + dn * 4)] }; }
const lum = h => { const n = parseInt(h.slice(1), 16); return ((n >> 16) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11); };
const lift = (c, w = '#ffd9a0') => mix(c, w, Math.max(.15, Math.min(.7, (190 - lum(c)) / 200)));
export const rastroCfg = (p, ph, ov) => { const r = rastroRead(p, ov ? 1 : ph), c = p.aura[ov ? 1 : ph];
  return { speed: .0016 + r.f * .0038, rise: r.rise, sag: .02, spread: r.spread, size: 90 + r.dn * 90, alpha: .13 + r.dn * .09, wob: .5, cols: [lift(c), lift(c, '#fff0d8'), lift(p.aura[(ov ? 2 : ph + 1) % 3])] }; };
export function RastroRead({ p, ph }) { const r = rastroRead(p, ph); return <div className="stage-read"><p>Leitura do rastro</p><dl>{[['Sobe', 0], ['Espalha', 1], ['Densidade', 2]].map(([l, i]) => <div key={l}><dt>{l}</dt><dd aria-label={`${r.lv[i]} de 5`}>{[1, 2, 3, 4, 5].map(k => <i key={k} className={k <= r.lv[i] ? 'on' : ''} />)}</dd></div>)}</dl></div>; }
export function Arc({ t, set, seg }) {
  const x = 20 + t * 9.6, yAt = u => 118 - 96 * 4 * u * (1 - u), y = yAt(t / 100); const pts = Array.from({ length: 61 }, (_, i) => `${i ? 'L' : 'M'}${20 + i * 16} ${yAt(i / 60).toFixed(1)}`).join('');
  return <div className="arc"><svg viewBox="0 0 1000 150" preserveAspectRatio="none" aria-hidden="true"><path d={pts} fill="none" stroke="currentColor" strokeOpacity=".25" vectorEffect="non-scaling-stroke" /><path d={pts.split('L').slice(0, Math.round(t * .6) + 1).join('L') + `L${x} ${y.toFixed(1)}`} fill="none" stroke="var(--gold)" strokeWidth="2.4" vectorEffect="non-scaling-stroke" /></svg>
    <span className="arc-h" style={{ left: x / 10 + '%', top: y / 1.5 + '%' }} aria-hidden="true"><b>{timeLabel(t, seg)}</b></span>{[20, 60].map(m => <span key={m} className="arc-m" style={{ left: (20 + m * 9.6) / 10 + '%', top: yAt(m / 100) / 1.5 + '%' }} aria-hidden="true" />)}
    <input type="range" min="0" max="100" value={t} onChange={e => set(+e.target.value)} aria-label="Tempo após a aplicação" aria-valuetext={`${timeLabel(t, seg)}: ${PH[phaseOf(t)][1]}`} /></div>;
}
export function Stage({ p, t, set, overview, setOverview, children, hero }) {
  const ph = phaseOf(t), ref = useRef(); const [sel, setSel] = useState(null), [mob, setMob] = useState(innerWidth < 760);
  useEffect(() => { const f = () => setMob(innerWidth < 760); addEventListener('resize', f); return () => removeEventListener('resize', f); }, []);
  useEffect(() => setSel(null), [ph, overview, p.id]);
  const notes = p.semNotas ? [] : p.plana ? p.notes.saida.slice(0, 5) : overview ? [p.notes.saida[0], p.notes.coracao[0], p.notes.fundo[0], p.notes.fundo[1]].filter((x, i, a) => x && a.indexOf(x) === i) : p.notes[K[ph]].slice(0, 5);
  const move = e => { if (mob || reduced()) return; const r = ref.current.getBoundingClientRect(); ref.current.style.setProperty('--mx', ((e.clientX - r.left) / r.width - .5).toFixed(3)); ref.current.style.setProperty('--my', ((e.clientY - r.top) / r.height - .5).toFixed(3)); };
  const pos = mob ? POSM : hero ? POSH : POS, power = overview ? .9 : [1.15, 1, .72][ph];
  return <div className={'stage' + (hero ? ' hero-s' : '')} ref={ref} onPointerMove={move} style={{ '--a0': p.aura[0], '--a1': p.aura[1], '--a2': p.aura[2], '--au': p.aura[overview ? 1 : ph] }}>
    <div className="stage-bg" /><div className="khatam" />
    <span className={'stage-ar' + (p.ar ? '' : ' lat')} lang={p.ar ? 'ar' : undefined} dir={p.ar ? 'rtl' : undefined} aria-hidden="true">{p.ar || p.short}</span>
    <Rastro p={p} origin={[.5, .46]} cfg={rastroCfg(p, ph, overview)} />
    <div className="stage-in">
      <img key={p.id} className="stage-b" src={p.img.frasco} alt={`Frasco de ${p.name}, ${p.brand}`} />
      <span className="stage-fl" aria-hidden="true" />
      {notes.map((n, i) => { const o = noteOf(n), [x, y, s] = pos[i]; return <button key={p.id + (overview ? 'o' : ph) + n} type="button" className={'ing' + (sel === n ? ' on' : '') + (x > 50 ? ' r' : '')} style={{ left: x + '%', top: y + '%', '--s': s, '--i': i }} aria-expanded={sel === n} onClick={() => setSel(sel === n ? null : n)}><span className="ing-f"><Ingredient {...o} /></span><span className="ing-l">{n}</span>{sel === n && <span className="ing-t" role="note">{o.tip}</span>}</button>; })}
    </div>{!hero && <RastroRead p={p} ph={overview ? 1 : ph} />}{children}
  </div>;
}
