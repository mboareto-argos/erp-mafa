import type { Metadata } from 'next';
import Link from 'next/link';
import { Bottle } from '@/components/bottle';
import { CepForm } from '@/components/cep-form';
import { HeroCopy, HomeHero } from '@/components/home-hero';
import { Icon } from '@/components/icon';
import { Trail } from '@/components/trail';
import { Card, Empty } from '@/components/ui';
import { Levels } from '@/components/ui-levels';
import {
  axis,
  isDecant,
  brl,
  productType,
  TYPE_INFO,
  type Item,
} from '@/lib/catalog/model';
import { readTrail, stageProduct, trailConfig } from '@/lib/catalog/stage';
import { getShowcaseOrNull } from '@/lib/server/catalog';

export const metadata: Metadata = { alternates: { canonical: '/' } };

export default async function Home() {
  // Sem o ERP, a página abre do mesmo jeito e avisa.
  const items = await getShowcaseOrNull();
  const list = items ?? [];
  const picks = [
    ...list.filter((item) => item.featured),
    ...list.filter((item) => !item.featured),
  ];
  // Um destaque por nome: a versão em spray não repete a do perfume.
  const names = new Set<string>();
  const stages = [...picks]
    .sort(
      (a, b) =>
        Number(productType(b) === 'perfume') -
        Number(productType(a) === 'perfume'),
    )
    .filter(
      (item) =>
        item.profile &&
        item.image &&
        !names.has(item.name) &&
        names.add(item.name),
    )
    .slice(0, 4)
    .flatMap((item) => stageProduct(item) ?? []);

  return (
    <>
      <section className="hero" aria-label="Apresentação">
        {stages.length > 0 ? (
          <HomeHero products={stages} count={list.length} />
        ) : (
          <div className="stage hero-s plain">
            <div className="stage-bg" />
            <div className="khatam" />
            <HeroCopy count={list.length} />
          </div>
        )}
      </section>

      <section className="sec sel">
        <div className="wrap">
          <div className="sel-h">
            <h2>Escolhas da curadoria</h2>
            {list.length > 0 && (
              <Link href="/catalogo" className="more">
                Ver todas <Icon name="arrow" />
              </Link>
            )}
          </div>
          {list.length > 0 ? (
            <div className="grid four">
              {picks.slice(0, 8).map((item) => (
                <Card key={item.slug} item={item} />
              ))}
            </div>
          ) : (
            <Empty
              title={
                items ? 'A seleção está chegando' : 'O catálogo não abriu agora'
              }
            >
              {items
                ? 'Os primeiros produtos aparecem aqui em breve.'
                : 'É um problema nosso, não seu. Tente de novo em alguns minutos.'}
            </Empty>
          )}
        </div>
      </section>

      <Trails items={list} />
      <Formats items={list} />

      <section className="sec dif">
        <div className="wrap dif-g">
          <div>
            <h2>Por que a MAFA</h2>
            <dl>
              {[
                [
                  'Poucas e bem escolhidas',
                  'Cada fragrância da seleção tem uma razão para estar aqui.',
                ],
                [
                  'Importados originais',
                  'Produtos importados, originais e selecionados.',
                ],
                [
                  'Explicação antes da compra',
                  'Composição, evolução e presença em linguagem simples.',
                ],
                [
                  'Gente do outro lado',
                  'Se a tela não bastar, o atendimento conversa com você.',
                ],
              ].map(([title, text]) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
          <div className="ent2">
            <h2>Entrega no ABC Paulista</h2>
            <p className="sm">
              A entrega não tem custo na área atendida. O prazo conta a partir
              da confirmação do pagamento.
            </p>
            <CepForm />
          </div>
        </div>
      </section>
    </>
  );
}

// Três fragrâncias da própria seleção, nos extremos de cada leitura.
function Trails({ items }: { items: Item[] }) {
  const pool = items.filter(
    (item) => item.profile && productType(item) === 'perfume',
  );
  const used = new Set<string>();
  const pick = (score: (item: Item) => number) => {
    const [best] = pool
      .filter((item) => !used.has(item.slug))
      .sort((a, b) => score(b) - score(a));
    if (best) used.add(best.slug);
    return best;
  };
  const value = (item: Item, code: string) => axis(item.profile, code) ?? 0;
  const cards = [
    {
      item: pick((i) => value(i, 'fresco') - value(i, 'doce')),
      title: 'Leve e fresco',
      text: 'Sobe rápido e some no ar. Fica perto de quem usa.',
    },
    {
      item: pick((i) => value(i, 'doce') - value(i, 'fresco')),
      title: 'Doce e cremoso',
      text: 'Fica baixo e denso, em volta do frasco. Envolve quem chega perto.',
    },
    {
      item: pick((i) => value(i, 'intenso') + (i.profile?.projection ?? 0) * 2),
      title: 'Quente e marcante',
      text: 'Se espalha para os lados e ocupa o espaço. Chega antes de você.',
    },
  ].flatMap(({ item, ...rest }) => {
    const stage = item && stageProduct(item);
    return stage ? [{ stage, ...rest }] : [];
  });
  if (cards.length < 3) return null;
  return (
    <section className="sec mani">
      <div className="wrap">
        <div className="two-h">
          <h2>Aprenda a ver um aroma</h2>
          <p className="lede">
            Chamamos de <b>rastro</b> a nuvem desenhada a partir da composição
            de cada fragrância. Repare em três coisas: <b>até onde sobe</b>{' '}
            (frescor), <b>quanto se espalha</b> (presença) e{' '}
            <b>quão densa fica</b> (doçura e corpo).
          </p>
        </div>
        <div className="ras3">
          {cards.map(({ stage, title, text }) => (
            <article key={stage.slug} className="ras">
              <div className="ras-c">
                <Trail
                  config={trailConfig(stage, 1)}
                  origin={[0.5, 0.62]}
                  density={0.4}
                />
                <Bottle
                  image={stage.image}
                  name={stage.name}
                  sizes="160px"
                  decorative
                />
              </div>
              <h3>{title}</h3>
              <p>{text}</p>
              <Levels className="ras-m" items={readTrail(stage, 1).levels} />
              <Link href={`/produto/${stage.slug}`}>{stage.name}</Link>
            </article>
          ))}
        </div>
      </div>
    </section>
  );
}

function Formats({ items }: { items: Item[] }) {
  const formats = (['splash', 'spray', 'locao'] as const).flatMap((type) => {
    const found = items.filter((item) => productType(item) === type);
    return found.length
      ? [
          {
            href: `/catalogo?tipo=${type}`,
            title: TYPE_INFO[type].plural,
            text: TYPE_INFO[type].description,
            note: `${found.length} ${found.length === 1 ? 'produto' : 'produtos'}`,
            image: found[0].image,
          },
        ]
      : [];
  });
  const decants = items.flatMap((item) =>
    item.variants.filter(isDecant).map((variant) => ({ item, variant })),
  );
  if (decants.length) {
    const lowest = Math.min(
      ...decants.map(({ variant }) => Number(variant.price)),
    );
    const volumes = [
      ...new Set(decants.map(({ variant }) => variant.volumeMl)),
    ].filter(Boolean);
    formats.push({
      href: `/catalogo?${volumes.map((v) => `decant=${v}`).join('&')}`,
      title: 'Decants',
      text: 'Uma pequena porção do perfume, para viver alguns dias com ele antes de escolher o frasco.',
      note: `A partir de ${brl(lowest)}`,
      image: decants[0].item.image,
    });
  }
  if (!formats.length) return null;
  return (
    <section className="sec corpo">
      <div className="wrap">
        <div className="two-h">
          <h2>Outros jeitos de usar</h2>
          <p className="lede">
            Mais leves que o perfume, feitos para reaplicar, ou em porções
            pequenas para experimentar.
          </p>
        </div>
        <ul className="fmt-g">
          {formats.map(({ href, title, text, note, image }) => (
            <li key={title}>
              <Link href={href}>
                <Bottle image={image} name={title} sizes="90px" decorative />
                <span>
                  <b>{title}</b>
                  <span>{text}</span>
                  <em>{note}</em>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
