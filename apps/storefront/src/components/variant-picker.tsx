'use client';

import { useId, useState } from 'react';
import {
  brl,
  businessDays,
  VARIANT_LABEL,
  volume,
  type Variant,
} from '@/lib/catalog/model';
import { addToCart } from './cart-store';
import { Icon } from './icon';
import { Price, promotionLabel } from './ui';

const AVAILABILITY = {
  available: 'Disponível',
  on_order: 'Por encomenda',
  unavailable: 'Indisponível no momento',
} as const;

export function VariantPicker({
  variants,
  initial,
  buy,
}: {
  variants: Variant[];
  initial: string;
  /** Produto para a sacola; `null` com a compra fechada. */
  buy: { slug: string; name: string } | null;
}) {
  const name = useId();
  const [selected, setSelected] = useState(initial);
  const variant = variants.find(({ id }) => id === selected) ?? variants[0];
  const promotion = promotionLabel(variant);
  const hasOther = variants.some((v) => v.availability !== 'unavailable');
  return (
    <>
      <fieldset className="vars">
        <legend>Escolha o tamanho</legend>
        {variants.map((option) => (
          <label
            key={option.id}
            className={[
              option.id === variant.id ? 'on' : '',
              option.availability === 'unavailable' ? 'off' : '',
            ].join(' ')}
          >
            <input
              type="radio"
              name={name}
              value={option.id}
              checked={option.id === variant.id}
              onChange={() => setSelected(option.id)}
            />
            <b>{volume(option) ?? 'Tamanho único'}</b>
            <span>
              {option.availability === 'unavailable'
                ? 'Indisponível'
                : option.type
                  ? VARIANT_LABEL[option.type]
                  : 'Produto'}
            </span>
            <em>{brl(option.price)}</em>
          </label>
        ))}
      </fieldset>
      <div aria-live="polite" className="buy-i">
        <div className="buy-p">
          <Price variant={variant} big />
          {promotion && <span className="flag st">{promotion}</span>}
        </div>
        <p className="deliv">
          <Icon name="pin" size={18} />
          <span>
            <b>{AVAILABILITY[variant.availability]}.</b>{' '}
            {variant.delivery
              ? `Entrega em ${businessDays(variant.delivery)} depois da confirmação do pagamento.`
              : hasOther
                ? 'Escolha outro tamanho ou volte em alguns dias.'
                : 'Volte em alguns dias.'}
          </span>
        </p>
      </div>
      {buy ? (
        <button
          type="button"
          className="btn gold"
          disabled={variant.availability === 'unavailable'}
          onClick={() => addToCart(buy, variant)}
        >
          <Icon name="bag" size={18} />
          {variant.availability === 'unavailable'
            ? 'Indisponível no momento'
            : 'Adicionar à sacola'}
        </button>
      ) : (
        <p className="soon">A compra pelo site abre em breve.</p>
      )}
    </>
  );
}
