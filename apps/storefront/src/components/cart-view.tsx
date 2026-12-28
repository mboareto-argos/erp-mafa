'use client';

import Link from 'next/link';
import {
  swapVariant,
  variantDetail,
  type cartTotals,
  type CartLine,
} from '@/lib/cart';
import { brl } from '@/lib/catalog/model';
import { Bottle } from './bottle';
import { updateCart } from './cart-store';
import { Icon } from './icon';

const setQuantity = (variantId: string, quantity: number) =>
  updateCart((entries) =>
    entries.map((entry) =>
      entry.variantId === variantId ? { ...entry, quantity } : entry,
    ),
  );

export function CartLines({
  lines,
  readOnly = false,
}: {
  lines: CartLine[];
  readOnly?: boolean;
}) {
  return (
    <ul className="lns">
      {lines.map((line) => (
        <Line key={line.variant.id} line={line} readOnly={readOnly} />
      ))}
    </ul>
  );
}

function Line({ line, readOnly }: { line: CartLine; readOnly: boolean }) {
  const { entry, product, variant } = line;
  const { quantity } = entry;
  const off = variant.availability === 'unavailable';
  const sizes = product.variants.filter(
    (v) => v.id === variant.id || v.availability !== 'unavailable',
  );
  return (
    <li className="ln">
      <Bottle
        image={product.image}
        name={product.name}
        sizes="72px"
        decorative
      />
      <div>
        {readOnly ? (
          <b>{product.name}</b>
        ) : (
          <Link href={`/produto/${product.slug}`}>
            <b>{product.name}</b>
          </Link>
        )}
        <span className="sm">
          {[
            product.brand,
            (readOnly || sizes.length < 2) && variantDetail(variant),
          ]
            .filter(Boolean)
            .join(' · ')}
        </span>
        {!readOnly && sizes.length > 1 && (
          <select
            aria-label={`Tamanho de ${product.name}`}
            value={variant.id}
            onChange={(event) => {
              const next = sizes.find((v) => v.id === event.target.value);
              if (next)
                updateCart((entries) => swapVariant(entries, variant.id, next));
            }}
          >
            {sizes.map((size) => (
              <option key={size.id} value={size.id}>
                {variantDetail(size) ?? 'Tamanho único'} · {brl(size.price)}
              </option>
            ))}
          </select>
        )}
        {off && (
          <span className="ln-off">
            Indisponível. Troque o tamanho ou remova para continuar.
          </span>
        )}
        {variant.availability === 'on_order' && (
          <span className="sm">Por encomenda, com prazo maior</span>
        )}
        {readOnly ? (
          <span className="sm">Quantidade: {quantity}</span>
        ) : (
          <div className="ln-a">
            <div
              className="qty"
              role="group"
              aria-label={`Quantidade de ${product.name}`}
            >
              <button
                type="button"
                aria-label="Diminuir"
                disabled={quantity <= 1}
                onClick={() => setQuantity(variant.id, quantity - 1)}
              >
                <Icon name="minus" size={16} />
              </button>
              <output aria-live="polite">{quantity}</output>
              <button
                type="button"
                aria-label="Aumentar"
                disabled={quantity >= variant.maxPerOrder}
                onClick={() => setQuantity(variant.id, quantity + 1)}
              >
                <Icon name="plus" size={16} />
              </button>
            </div>
            <button
              type="button"
              className="lk"
              aria-label={`Remover ${product.name}`}
              onClick={() =>
                updateCart((entries) =>
                  entries.filter((e) => e.variantId !== variant.id),
                )
              }
            >
              Remover
            </button>
          </div>
        )}
        {!readOnly && quantity >= variant.maxPerOrder && (
          <span className="sm">Limite por pedido: {variant.maxPerOrder}</span>
        )}
      </div>
      <strong>
        {variant.referencePrice && (
          <s>
            <span className="sr">De </span>
            {brl(Number(variant.referencePrice) * quantity)}
          </s>
        )}
        {brl(Number(variant.price) * quantity)}
      </strong>
    </li>
  );
}

export function Summary({ totals }: { totals: ReturnType<typeof cartTotals> }) {
  return (
    <dl className="sum">
      {totals.discount > 0 && (
        <>
          <div>
            <dt>Subtotal</dt>
            <dd>{brl(totals.full)}</dd>
          </div>
          <div className="dsc">
            <dt>Descontos</dt>
            <dd>− {brl(totals.discount)}</dd>
          </div>
        </>
      )}
      <div>
        <dt>Entrega</dt>
        <dd>Grátis</dd>
      </div>
      <div className="tot">
        <dt>Total</dt>
        <dd>{brl(totals.total)}</dd>
      </div>
    </dl>
  );
}

export function Notices({ notices }: { notices: string[] }) {
  return (
    <div role="status">
      {notices.length > 0 && (
        <ul className="notes">
          {notices.map((notice, i) => (
            <li key={i}>{notice}</li>
          ))}
        </ul>
      )}
    </div>
  );
}
