'use client';

import { useMemo, useState, type ReactNode } from 'react';
import {
  phaseAt,
  PHASES,
  readTrail,
  timeAt,
  trailConfig,
  type StageNote,
  type StageProduct,
} from '@/lib/catalog/stage';
import { Bottle } from './bottle';
import { Ingredient } from './ingredient';
import { Trail } from './trail';
import { Levels } from './ui-levels';

// Posição de cada nota em volta do frasco: [x, y, escala] no computador e no
// celular (a troca é feita no CSS).
const SPOTS: { wide: number[]; narrow: number[] }[] = [
  { wide: [14, 24, 1.25], narrow: [13, 20, 1] },
  { wide: [84, 20, 1], narrow: [86, 24, 0.95] },
  { wide: [10, 64, 0.9], narrow: [12, 60, 0.9] },
  { wide: [88, 60, 1.2], narrow: [88, 58, 1] },
  { wide: [74, 86, 0.75], narrow: [80, 84, 0.7] },
];

function visibleNotes(product: StageProduct, phase: number | null) {
  const [top, heart, base] = product.notes;
  if (product.flat) return [...top, ...heart, ...base].slice(0, 5);
  if (phase !== null) return product.notes[phase].slice(0, 5);
  const mixed = [top[0], heart[0], base[0], base[1]].filter(Boolean);
  return [...new Map(mixed.map((note) => [note.code, note])).values()];
}

/** Palco: frasco, notas e rastro. `phase` nulo mostra a visão geral. */
export function Stage({
  product,
  phase,
  hero = false,
  children,
}: {
  product: StageProduct;
  phase: number | null;
  hero?: boolean;
  children?: ReactNode;
}) {
  const config = useMemo(
    () => trailConfig(product, phase ?? 1),
    [product, phase],
  );
  const notes = visibleNotes(product, phase);
  const [a0, a1, a2] = product.aura;

  return (
    <div
      className={hero ? 'stage hero-s' : 'stage'}
      style={{
        '--a0': a0,
        '--a1': a1,
        '--a2': a2,
        '--au': product.aura[phase ?? 1],
      }}
      onPointerMove={(event) => {
        // Paralaxe leve, só com mouse. O CSS a desliga com movimento reduzido.
        if (event.pointerType !== 'mouse') return;
        const box = event.currentTarget.getBoundingClientRect();
        const { style } = event.currentTarget;
        style.setProperty(
          '--mx',
          ((event.clientX - box.left) / box.width - 0.5).toFixed(3),
        );
        style.setProperty(
          '--my',
          ((event.clientY - box.top) / box.height - 0.5).toFixed(3),
        );
      }}
    >
      <div className="stage-bg" />
      <div className="khatam" />
      <span
        className={product.arabicName ? 'stage-ar' : 'stage-ar lat'}
        lang={product.arabicName ? 'ar' : undefined}
        dir={product.arabicName ? 'rtl' : undefined}
        aria-hidden="true"
      >
        {product.arabicName ?? product.name}
      </span>
      <Trail config={config} />
      <div className="stage-in">
        <Bottle
          key={product.slug}
          image={product.image}
          name={product.name}
          className="stage-b"
          sizes="(min-width: 1080px) 420px, 56vw"
          priority
        />
        <span className="stage-fl" aria-hidden="true" />
        <Notes key={`${product.slug}-${phase ?? 'geral'}`} notes={notes} />
      </div>
      {!hero && (
        <div className="stage-read">
          <p>Leitura do rastro</p>
          <Levels
            className="lv"
            items={readTrail(product, phase ?? 1).levels}
          />
        </div>
      )}
      {children}
    </div>
  );
}

function Notes({ notes }: { notes: StageNote[] }) {
  const [open, setOpen] = useState<string | null>(null);
  return (
    <ul className="ings" aria-label="Notas da fragrância">
      {notes.map((note, i) => {
        const { wide, narrow } = SPOTS[i];
        const selected = open === note.code;
        return (
          <li
            key={note.code}
            className={`ing${selected ? ' on' : ''}${wide[0] > 50 ? ' r' : ''}`}
            style={{
              '--x': `${wide[0]}%`,
              '--y': `${wide[1]}%`,
              '--s': wide[2],
              '--xm': `${narrow[0]}%`,
              '--ym': `${narrow[1]}%`,
              '--sm': narrow[2],
              '--i': i,
            }}
          >
            <button
              type="button"
              aria-expanded={note.tip ? selected : undefined}
              disabled={!note.tip}
              onClick={() => setOpen(selected ? null : note.code)}
              onKeyDown={(event) => event.key === 'Escape' && setOpen(null)}
            >
              <span className="ing-f">
                <Ingredient kind={note.kind} color={note.color} />
              </span>
              <span className="ing-l">{note.name}</span>
            </button>
            {selected && <span className="ing-t">{note.tip}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** Arco do tempo: um controle deslizante comum, desenhado como o arco. */
export function TimeArc({
  product,
  time,
  onChange,
}: {
  product: StageProduct;
  time: number;
  onChange: (time: number) => void;
}) {
  const y = (u: number) => 118 - 96 * 4 * u * (1 - u);
  const path = (until: number) =>
    Array.from({ length: Math.round(until * 0.6) + 1 }, (_, i) => {
      const u = i / 60;
      return `${i ? 'L' : 'M'}${20 + u * 960} ${y(u).toFixed(1)}`;
    }).join('');
  const at = (t: number) => ({
    left: `${(20 + t * 9.6) / 10}%`,
    top: `${(y(t / 100) / 1.5).toFixed(2)}%`,
  });
  const label = timeAt(time, product.phases);
  return (
    <div className="arc">
      <svg viewBox="0 0 1000 150" preserveAspectRatio="none" aria-hidden="true">
        <g fill="none">
          <path
            d={path(100)}
            stroke="currentColor"
            strokeOpacity=".25"
            vectorEffect="non-scaling-stroke"
          />
          <path
            d={`${path(time)}L${20 + time * 9.6} ${y(time / 100).toFixed(1)}`}
            stroke="var(--gold)"
            strokeWidth="2.4"
            vectorEffect="non-scaling-stroke"
          />
        </g>
      </svg>
      {[20, 60].map((mark) => (
        <span
          key={mark}
          className="arc-m"
          style={at(mark)}
          aria-hidden="true"
        />
      ))}
      <span className="arc-h" style={at(time)} aria-hidden="true">
        <b>{label}</b>
      </span>
      <input
        type="range"
        min={0}
        max={100}
        value={time}
        onChange={(event) => onChange(Number(event.target.value))}
        aria-label="Tempo depois de aplicar"
        aria-valuetext={`${label}: ${PHASES[phaseAt(time)].name}`}
      />
    </div>
  );
}
