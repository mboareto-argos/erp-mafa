'use client';

import Link from 'next/link';
import { useState } from 'react';
import { phaseAt, PHASES, type StageProduct } from '@/lib/catalog/stage';
import { Bottle } from './bottle';
import { Icon } from './icon';
import { Stage, TimeArc } from './stage';

export function HeroCopy({ count }: { count: number }) {
  return (
    <div className="hero-t wrap">
      <h1>Descubra a fragrância que traduz você.</h1>
      <p>
        Você não sente o cheiro pela tela. Por isso, aqui cada perfume mostra do
        que é feito, como muda com as horas e até onde chega.
      </p>
      <div className="paths">
        <Link href="/catalogo" className="path pri">
          <b>Explorar fragrâncias</b>
          <span>
            {count > 0
              ? `${count} ${count === 1 ? 'produto' : 'produtos'}, com busca por sensação`
              : 'Busca por aroma, ocasião ou sensação'}
          </span>
          <Icon name="arrow" size={18} />
        </Link>
      </div>
    </div>
  );
}

export function HomeHero({
  products,
  count,
}: {
  products: StageProduct[];
  count: number;
}) {
  const [index, setIndex] = useState(0);
  const [time, setTime] = useState(8);
  const product = products[index];
  const phase = phaseAt(time);
  return (
    <Stage product={product} phase={phase} hero>
      <HeroCopy count={count} />
      <div className="hero-c">
        <Link href={`/produto/${product.slug}`} className="hero-n">
          {product.brand && <em>{product.brand}</em>}
          <b>{product.name}</b>
          <span>{product.tagline}</span>
        </Link>
        {products.length > 1 && (
          <div
            className="hero-d"
            role="group"
            aria-label="Escolher o perfume em destaque"
          >
            {products.map((entry, i) => (
              <button
                key={entry.slug}
                type="button"
                aria-label={`Mostrar ${entry.name}`}
                aria-pressed={i === index}
                onClick={() => {
                  setIndex(i);
                  setTime(8);
                }}
              >
                <Bottle
                  image={entry.image}
                  name={entry.name}
                  sizes="48px"
                  eager
                  decorative
                />
              </button>
            ))}
          </div>
        )}
      </div>
      <div className="hero-a">
        <p className="hero-ph" aria-live="polite">
          <b>{PHASES[phase].title}</b> {product.journey[phase]}
        </p>
        <TimeArc product={product} time={time} onChange={setTime} />
        <p className="arc-hint">
          Toque nas notas ou arraste o arco para ver o perfume ao longo das
          horas.
        </p>
      </div>
    </Stage>
  );
}
