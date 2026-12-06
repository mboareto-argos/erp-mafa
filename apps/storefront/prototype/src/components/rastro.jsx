// Rastro: a silagem tornada visível. Cor = fase, volume = intensidade, alcance = projeção, velocidade = frescor.
import { mix } from './ingredients.jsx';
const { useRef, useEffect } = React;
export const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const sprites = {};
const sprite = c => sprites[c] || (sprites[c] = (() => { const k = document.createElement('canvas'); k.width = k.height = 96; const x = k.getContext('2d'), g = x.createRadialGradient(48, 48, 0, 48, 48, 48); g.addColorStop(0, c + 'cc'); g.addColorStop(.4, c + '55'); g.addColorStop(1, c + '00'); x.fillStyle = g; x.fillRect(0, 0, 96, 96); return k; })());
const hexOnly = c => c.length === 7 ? c : '#c49a28';
// cfg (opcional) fixa o comportamento: speed (vida/quadro), rise e sag (fração da altura), spread (fração da largura), size (px), alpha, wob, cols.
export function Rastro({ p, phase = 0, power = 1, origin = [.5, .3], dark = true, className = '', density = 1, cfg }) {
  const ref = useRef(), st = useRef({}); Object.assign(st.current, { p, phase, power, cfg });
  useEffect(() => {
    const cv = ref.current, x = cv.getContext('2d'); let raf = 0, vis = true, W = 0, H = 0, t = Math.random() * 100;
    const N = Math.round((innerWidth < 700 ? 60 : 110) * density), parts = Array.from({ length: N }, (_, i) => ({ l: i / N, s: Math.random() * 6.28, k: Math.random(), dir: i % 2 ? 1 : -1 }));
    const size = () => { const r = cv.getBoundingClientRect(), d = Math.min(1.5, devicePixelRatio || 1); W = r.width; H = r.height; cv.width = W * d; cv.height = H * d; x.setTransform(d, 0, 0, d, 0, 0); };
    const frame = () => {
      const { p, phase, power } = st.current, d = p.dna, fresh = d.fresco / 10, int = d.intenso / 10, reach = .16 + p.proj * .085;
      x.clearRect(0, 0, W, H); x.globalCompositeOperation = dark ? 'lighter' : 'multiply';
      const T0 = st.current.cfg; if (T0) { const C = st.current.cur = st.current.cur ? Object.fromEntries(Object.entries(T0).map(([k, v]) => [k, typeof v === 'number' ? st.current.cur[k] + (v - st.current.cur[k]) * .06 : v])) : { ...T0 }; const k = W < 700 ? .8 : 1; for (const q of parts) { q.l += C.speed * (.7 + q.k * .6); if (q.l > 1) { q.l = 0; q.s = Math.random() * 6.28; } const l = q.l;
        const px = W * origin[0] + q.dir * C.spread * W * Math.pow(l, 1.3) * (.2 + q.k) + Math.sin(q.s + l * 6 + t * .4) * C.wob * W * .05 * l, py = H * origin[1] - C.rise * H * l + C.sag * H * l * l + Math.cos(q.s + l * 3) * H * .025;
        const sz = C.size * k * (.25 + .75 * l); x.globalAlpha = Math.pow(Math.sin(Math.PI * l), .8) * C.alpha; x.drawImage(sprite(C.cols[q.k < .5 ? 0 : q.k < .8 ? 1 : 2]), px - sz, py - sz, sz * 2, sz * 2); } t += .016; return; }
      const c0 = dark ? mix(hexOnly(p.aura[phase]), '#ffd9a0', .2) : hexOnly(p.aura[phase]), c1 = mix(c0, dark ? '#ffe6b8' : '#ffffff', .3), c2 = hexOnly(p.aura[(phase + 1) % 3]);
      for (const q of parts) {
        q.l += (.0011 + fresh * .0017) * (.6 + q.k * .8); if (q.l > 1) { q.l = 0; q.s = Math.random() * 6.28; }
        const l = q.l, sw = Math.sin(l * (3 + fresh * 5) + q.s + t * .3) * (.35 + l), R = Math.min(W, 1100) * reach * power;
        const px = W * origin[0] + (q.dir * l * l * R * (.1 + q.k * 1.4) + sw * R * .28), py = H * origin[1] - l * H * (.16 + fresh * .24) + Math.cos(q.s + l * 4) * H * .05 + l * l * H * (1 - fresh) * .22;
        const sz = (26 + l * 150 * (.5 + int * .7)) * (W < 700 ? .62 : 1), a = Math.sin(Math.PI * l) * (.05 + int * .12) * (.5 + power * .5) * (dark ? 1 : .8);
        x.globalAlpha = a; x.drawImage(sprite(q.k < .55 ? c0 : q.k < .8 ? c1 : c2), px - sz, py - sz, sz * 2, sz * 2);
      }
      t += .016;
    };
    const loop = () => { if (vis) frame(); raf = requestAnimationFrame(loop); };
    size(); const ro = new ResizeObserver(() => { size(); if (reduced()) frame(); }); ro.observe(cv);
    const io = new IntersectionObserver(e => { vis = e[0].isIntersecting; }); io.observe(cv);
    for (let i = 0; i < 40; i++) parts.forEach(q => { q.l = (q.l + .013) % 1; });
    frame(); if (!reduced()) loop();
    return () => { cancelAnimationFrame(raf); ro.disconnect(); io.disconnect(); };
  }, [p.id, reduced() ? phase : 0]);
  return <canvas ref={ref} className={'rastro ' + className} aria-hidden="true" />;
}
