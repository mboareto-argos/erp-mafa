import Link from 'next/link';
import type { ReactNode } from 'react';
import {
  brl,
  GENDER_LABEL,
  isDecant,
  mainVariant,
  productType,
  TYPE_INFO,
  volume,
  aura,
  type Item,
  type Variant,
} from '@/lib/catalog/model';
import { Bottle } from './bottle';
import { Icon } from './icon';

/** "De/por" só quando o ERP manda o preço de referência (ADR-0018). */
export function Price({
  variant,
  big = false,
}: {
  variant: Pick<Variant, 'price' | 'referencePrice'>;
  big?: boolean;
}) {
  return (
    <span className={big ? 'price big' : 'price'}>
      {variant.referencePrice && (
        <s>
          <span className="sr">De </span>
          {brl(variant.referencePrice)}
        </s>
      )}
      {variant.referencePrice && <span className="sr">por </span>}
      <b>{brl(variant.price)}</b>
    </span>
  );
}

export const promotionLabel = (variant: Variant) =>
  variant.referencePrice && variant.promotionEndsAt
    ? `Oferta até ${new Date(variant.promotionEndsAt).toLocaleDateString(
        'pt-BR',
        { day: '2-digit', month: '2-digit', timeZone: 'America/Sao_Paulo' },
      )}`
    : null;

export function Card({
  item,
  reasons = [],
  heading: Heading = 'h3',
  eager = false,
}: {
  item: Item;
  eager?: boolean;
  reasons?: string[];
  heading?: 'h2' | 'h3';
}) {
  const variant = mainVariant(item);
  const decant = item.variants.find(
    (entry) =>
      isDecant(entry) &&
      entry !== variant &&
      entry.availability !== 'unavailable',
  );
  const promotion = promotionLabel(variant);
  const [, , glow] = aura(item.profile);
  return (
    <article className="card" style={{ '--a2': glow }}>
      <div className="card-v">
        <Bottle
          eager={eager}
          image={item.image}
          name={item.name}
          className="card-f"
          sizes="(min-width: 960px) 22vw, (min-width: 700px) 30vw, 45vw"
          decorative
        />
        {promotion && <span className="flag">{promotion}</span>}
      </div>
      <div className="card-t">
        <p className="over">
          {[
            item.brand,
            productType(item) === 'perfume'
              ? item.gender && GENDER_LABEL[item.gender]
              : TYPE_INFO[productType(item)].label,
          ]
            .filter(Boolean)
            .join(' · ')}
        </p>
        <Heading className="card-h">
          <Link href={`/produto/${item.slug}`}>{item.name}</Link>
        </Heading>
        <p className="line">
          {item.profile?.editorial.tagline ?? item.shortDescription}
        </p>
        {reasons.length > 0 && (
          <ul className="why" aria-label="Combina com a busca">
            {reasons.map((reason) => (
              <li key={reason}>
                <Icon name="check" size={12} />
                {reason}
              </li>
            ))}
          </ul>
        )}
        {item.profile && item.profile.accords.length > 0 && (
          <p className="traits">
            {item.profile.accords
              .slice(0, 3)
              .map((accord) => accord.name)
              .join(' · ')}
          </p>
        )}
        <div className="card-p">
          <Price variant={variant} />
          <span className="ml">{volume(variant)}</span>
        </div>
        {variant.availability === 'unavailable' ? (
          <p className="dec">Indisponível no momento</p>
        ) : (
          decant && (
            <p className="dec">
              ou decant de {volume(decant)} por {brl(decant.price)}
            </p>
          )
        )}
      </div>
    </article>
  );
}

export function Empty({
  title,
  children,
  actions,
}: {
  title: string;
  children: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <div className="empty">
      <svg viewBox="0 0 200 110" aria-hidden="true">
        <g fill="none" stroke="var(--gold)">
          <path d="M20 100A80 80 0 0 1 180 100" strokeWidth="1.2" />
          <path d="M50 100A50 50 0 0 1 150 100" strokeOpacity=".5" />
          <path d="M76 100A24 24 0 0 1 124 100" strokeOpacity=".3" />
        </g>
      </svg>
      <h2>{title}</h2>
      <p>{children}</p>
      {actions && <div className="row-b">{actions}</div>}
    </div>
  );
}

export function Head({ title, lede }: { title: string; lede?: string }) {
  return (
    <header className="head">
      <h1>{title}</h1>
      {lede && <p className="lede">{lede}</p>}
    </header>
  );
}
