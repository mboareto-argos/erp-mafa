'use client';

import { useState } from 'react';
import {
  phaseAt,
  PHASES,
  phaseTimes,
  type StageProduct,
} from '@/lib/catalog/stage';
import { Stage, TimeArc } from './stage';

const START = [8, 38, 82];

export function ProductStage({ product }: { product: StageProduct }) {
  // `null`: visão geral, com notas das três fases.
  const [time, setTime] = useState<number | null>(null);
  const phase = time === null ? null : phaseAt(time);
  const hasNotes = product.notes.some((layer) => layer.length > 0);
  const hasPhases = hasNotes && !product.flat;
  return (
    <Stage product={product} phase={phase}>
      {hasPhases && (
        <div
          className="pdp-tabs"
          role="group"
          aria-label="Etapas da fragrância"
        >
          <button
            type="button"
            aria-pressed={time === null}
            onClick={() => setTime(null)}
          >
            Visão geral
          </button>
          {PHASES.map(({ name }, i) => (
            <button
              key={name}
              type="button"
              aria-pressed={phase === i}
              onClick={() => setTime(START[i])}
            >
              {name}
            </button>
          ))}
        </div>
      )}
      <div className="pdp-ph" aria-live="polite">
        {phase === null ? (
          <p>
            {product.tagline}
            {hasNotes && ' Toque nas notas para saber o que cada uma traz.'}
          </p>
        ) : (
          <p>
            <b>
              {PHASES[phase].title} · {phaseTimes(product.phases)[phase]}
            </b>
            {product.journey[phase]}
          </p>
        )}
      </div>
      {hasPhases && (
        <div className="pdp-arc">
          <TimeArc product={product} time={time ?? 0} onChange={setTime} />
        </div>
      )}
    </Stage>
  );
}
