'use client';

import { useEffect, useRef } from 'react';
import type { TrailConfig } from '@/lib/catalog/stage';

// Rastro: a nuvem do perfume, em canvas. É decorativo (aria-hidden); o que ele
// mostra também está em texto. Com "reduzir movimento", desenha um quadro só.
type Particle = { life: number; seed: number; k: number; side: 1 | -1 };

const sprites = new Map<string, HTMLCanvasElement>();
function sprite(color: string) {
  const known = sprites.get(color);
  if (known) return known;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 96;
  const context = canvas.getContext('2d')!;
  const gradient = context.createRadialGradient(48, 48, 0, 48, 48, 48);
  gradient.addColorStop(0, `${color}cc`);
  gradient.addColorStop(0.4, `${color}55`);
  gradient.addColorStop(1, `${color}00`);
  context.fillStyle = gradient;
  context.fillRect(0, 0, 96, 96);
  sprites.set(color, canvas);
  return canvas;
}

export function Trail({
  config,
  origin = [0.5, 0.46],
  density = 1,
}: {
  config: TrailConfig;
  origin?: [number, number];
  density?: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const target = useRef(config);
  const redraw = useRef<() => void>(null);
  const [originX, originY] = origin;

  useEffect(() => {
    target.current = config;
    redraw.current?.();
  }, [config]);

  useEffect(() => {
    const canvas = canvasRef.current;
    const context = canvas?.getContext('2d');
    if (!canvas || !context) return;
    const still = matchMedia('(prefers-reduced-motion: reduce)');
    const count = Math.round((innerWidth < 700 ? 60 : 110) * density);
    const particles: Particle[] = Array.from({ length: count }, (_, i) => ({
      life: i / count,
      seed: Math.random() * 6.28,
      k: Math.random(),
      side: i % 2 ? 1 : -1,
    }));
    let current = { ...target.current };
    let width = 0;
    let height = 0;
    let time = 0;
    let frame = 0;

    const draw = () => {
      const goal = target.current;
      // A nuvem muda aos poucos de uma fase para a outra.
      const ease = (key: Exclude<keyof TrailConfig, 'colors'>) =>
        still.matches
          ? goal[key]
          : current[key] + (goal[key] - current[key]) * 0.06;
      current = {
        speed: ease('speed'),
        rise: ease('rise'),
        sag: ease('sag'),
        spread: ease('spread'),
        size: ease('size'),
        alpha: ease('alpha'),
        wobble: ease('wobble'),
        colors: goal.colors,
      };
      context.clearRect(0, 0, width, height);
      context.globalCompositeOperation = 'lighter';
      // As partículas acompanham a largura: em quadro pequeno, a soma das
      // luzes estouraria em branco.
      const scale = Math.max(0.55, Math.min(1, width / 800));
      for (const p of particles) {
        p.life += current.speed * (0.7 + p.k * 0.6);
        if (p.life > 1) {
          p.life = 0;
          p.seed = Math.random() * 6.28;
        }
        const l = p.life;
        const x =
          width * originX +
          p.side * current.spread * width * l ** 1.3 * (0.2 + p.k) +
          Math.sin(p.seed + l * 6 + time * 0.4) *
            current.wobble *
            width *
            0.05 *
            l;
        const y =
          height * originY -
          current.rise * height * l +
          current.sag * height * l * l +
          Math.cos(p.seed + l * 3) * height * 0.025;
        const size = current.size * scale * (0.25 + 0.75 * l);
        context.globalAlpha =
          Math.sin(Math.PI * l) ** 0.8 * current.alpha * scale;
        const color = current.colors[p.k < 0.5 ? 0 : p.k < 0.8 ? 1 : 2];
        context.drawImage(
          sprite(color),
          x - size,
          y - size,
          size * 2,
          size * 2,
        );
      }
      time += 0.016;
    };

    let visible = false;
    const loop = () => {
      draw();
      frame = requestAnimationFrame(loop);
    };
    const play = () => {
      cancelAnimationFrame(frame);
      if (still.matches) draw();
      else if (visible) loop();
    };
    const resize = new ResizeObserver(() => {
      const box = canvas.getBoundingClientRect();
      const ratio = Math.min(1.5, devicePixelRatio || 1);
      width = box.width;
      height = box.height;
      canvas.width = width * ratio;
      canvas.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      draw();
    });
    // Fora da tela, a animação para.
    const seen = new IntersectionObserver(([entry]) => {
      visible = entry.isIntersecting;
      play();
    });
    resize.observe(canvas);
    seen.observe(canvas);
    still.addEventListener('change', play);
    redraw.current = () => {
      if (still.matches) draw();
    };
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      seen.disconnect();
      still.removeEventListener('change', play);
      redraw.current = null;
    };
  }, [density, originX, originY]);

  return <canvas ref={canvasRef} className="rastro" aria-hidden="true" />;
}
