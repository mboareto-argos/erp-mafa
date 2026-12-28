import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { Bottle } from '@/components/bottle';
import { CepForm } from '@/components/cep-form';
import { Icon } from '@/components/icon';
import { Ingredient } from '@/components/ingredient';
import { ProductStage } from '@/components/product-stage';
import {
  axisWord,
  contextWord,
  Fixation,
  Presence,
  Seasons,
  Signature,
} from '@/components/profile-charts';
import { Card } from '@/components/ui';
import { VariantPicker } from '@/components/variant-picker';
import {
  aura,
  brl,
  FIXATION,
  flatNotes,
  GENDER_LABEL,
  mainVariant,
  productType,
  PROJECTION,
  TYPE_INFO,
  type Item,
  type Profile,
} from '@/lib/catalog/model';
import { noteColor, noteKind } from '@/lib/catalog/notes';
import { alternatives, sameLine, similar } from '@/lib/catalog/related';
import { PHASES, phaseTimes, stageProduct } from '@/lib/catalog/stage';
import { mix } from '@/lib/color';
import { productJsonLd } from '@/lib/json-ld';
import { getProduct, getShowcase } from '@/lib/server/catalog';
import { checkoutEnabled, siteUrl, whatsappLink } from '@/lib/site';

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const product = await getProduct((await params).slug);
  if (!product) return { title: 'Produto não encontrado' };
  const title = [product.name, product.brand].filter(Boolean).join(', ');
  return {
    title,
    description: product.shortDescription,
    alternates: { canonical: `/produto/${product.slug}` },
    openGraph: {
      title,
      description: product.shortDescription,
      url: `/produto/${product.slug}`,
      images: product.image ? [product.image.url] : undefined,
    },
  };
}

const REFERENCE_TEXT = {
  inspiracao_documentada: 'Inspiração documentada',
  similaridade_validada: 'Semelhança conferida pela curadoria',
  caracteristicas_compartilhadas: 'Características em comum',
} as const;

export default async function ProductPage({ params }: Props) {
  const product = await getProduct((await params).slug);
  if (!product) notFound();
  const { olfactory: profile } = product;
  const item: Item = { ...product, profile };
  const items = await getShowcase();
  const type = TYPE_INFO[productType(item)];
  const stage = stageProduct(item);
  const colors = aura(profile);
  const strong = mix(colors[1], '#2a1c08', 0.35);
  const help = whatsappLink(
    `Olá! Estou vendo ${product.name} no site da MAFA Store e gostaria de ajuda.`,
  );
  const essentials = profile
    ? [
        profile.family?.name,
        profile.projection &&
          `Projeção ${PROJECTION[profile.projection].toLowerCase()}`,
        profile.fixation &&
          `Fixação ${FIXATION[profile.fixation].toLowerCase()}`,
      ].filter(Boolean)
    : [];
  const gallery = product.images.filter(
    (image) => image.url !== product.image?.url,
  );
  const line = sameLine(item, items);

  return (
    <article
      className="pdp"
      style={{
        '--a0': colors[0],
        '--a1': colors[1],
        '--a2': colors[2],
        '--ad': strong,
      }}
    >
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{
          __html: productJsonLd(product, siteUrl()),
        }}
      />
      <div className="pdp-top">
        {stage ? (
          <ProductStage product={stage} />
        ) : (
          <div className="stage" style={{ '--au': colors[1] }}>
            <div className="stage-bg" />
            <div className="khatam" />
            <div className="stage-in">
              <Bottle
                image={product.image}
                name={product.name}
                className="stage-b"
                sizes="(min-width: 1080px) 420px, 56vw"
                priority
              />
            </div>
          </div>
        )}
        <div className="pdp-buy">
          <nav className="crumb" aria-label="Você está em">
            <Link href="/catalogo">Fragrâncias</Link>
            {product.brand && (
              <>
                <span aria-hidden="true">/</span>
                <Link
                  href={`/catalogo?marca=${encodeURIComponent(product.brand)}`}
                >
                  {product.brand}
                </Link>
              </>
            )}
          </nav>
          <p className="over">
            {[
              type.label,
              product.brand,
              product.gender && GENDER_LABEL[product.gender],
            ]
              .filter(Boolean)
              .join(' · ')}
          </p>
          <h1>{product.name}</h1>
          {essentials.length > 0 && (
            <ul className="ess" aria-label="Características essenciais">
              {essentials.map((text) => (
                <li key={text}>{text}</li>
              ))}
            </ul>
          )}
          <p className="story">
            {profile?.editorial.story ?? product.shortDescription}
          </p>
          <VariantPicker
            variants={product.variants}
            initial={mainVariant(product).id}
            buy={
              checkoutEnabled()
                ? { slug: product.slug, name: product.name }
                : null
            }
          />
          {help ? (
            <a
              href={help}
              className="btn line"
              target="_blank"
              rel="noopener noreferrer"
            >
              <Icon name="chat" size={18} />
              Pedir ajuda pelo WhatsApp
            </a>
          ) : null}
          <p className="tdesc">{type.description}</p>
          {line.length > 0 && (
            <div className="fmt">
              <p>Também nesta fragrância</p>
              <ul>
                {line.map((other) => (
                  <li key={other.slug}>
                    <Link href={`/produto/${other.slug}`}>
                      <Bottle
                        image={other.image}
                        name={other.name}
                        sizes="40px"
                        decorative
                      />
                      <span>
                        <b>{other.name}</b>
                        <em>
                          {TYPE_INFO[productType(other)].label}
                          {' · '}
                          {brl(mainVariant(other).price)}
                        </em>
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      </div>

      {product.longDescription && (
        <section className="sec long">
          <div className="wrap">
            <h2>Sobre {product.name}</h2>
            {product.longDescription.split(/\n{2,}/).map((text, i) => (
              <p key={i} className="lede">
                {text}
              </p>
            ))}
          </div>
        </section>
      )}

      {profile && <Sheet item={item} profile={profile} color={strong} />}

      <section className="sec gal">
        <div className="wrap gal-g">
          {gallery.map((image) => (
            <Bottle
              key={image.url}
              image={image}
              name={product.name}
              sizes="(min-width: 860px) 33vw, 50vw"
            />
          ))}
          <div>
            <h2>Chega até você?</h2>
            <p>Confira o prazo antes de escolher.</p>
            <CepForm />
          </div>
        </div>
      </section>

      <Related item={item} items={items} />
    </article>
  );
}

// Ficha olfativa: só existe quando a curadoria aprovou (o ERP manda `null`).
function Sheet({
  item,
  profile,
  color,
}: {
  item: Item;
  profile: Profile;
  color: string;
}) {
  const { editorial } = profile;
  const flat = flatNotes(profile);
  const layers = [
    profile.notes.saida,
    profile.notes.coracao,
    profile.notes.fundo,
  ];
  const journey = [
    editorial.journey.top,
    editorial.journey.heart,
    editorial.journey.base,
  ];
  const times = phaseTimes(TYPE_INFO[productType(item)].phases);
  const colors = aura(profile);
  const metaphors = [
    ['Se fosse um tecido', editorial.ifItWere.fabric],
    ['Se fosse uma hora', editorial.ifItWere.hour],
    ['Se fosse um lugar', editorial.ifItWere.place],
    ['Se fosse um som', editorial.ifItWere.sound],
  ].filter(([, text]) => text);
  const occasions = profile.contexts
    .filter((entry) => entry.group === 'ocasiao')
    .sort((a, b) => b.score - a.score);
  const climate = profile.contexts.filter((entry) => entry.group === 'clima');
  const all = layers.flat();
  return (
    <>
      <section className="sec">
        <div className="wrap pers">
          <div>
            <h2>{editorial.persona ?? 'Personalidade'}</h2>
            {profile.family && (
              <p className="lede">
                {profile.family.name}
                {profile.family.description &&
                  `: ${profile.family.description.toLowerCase()}`}
                .
              </p>
            )}
            {profile.accords.length > 0 && (
              <ul
                className="acc"
                aria-label="Acordes, do mais forte ao mais leve"
              >
                {[...profile.accords]
                  .sort((a, b) => b.weight - a.weight)
                  .map((accord) => (
                    <li key={accord.code} style={{ '--w': accord.weight }}>
                      {accord.name}
                    </li>
                  ))}
              </ul>
            )}
          </div>
          {metaphors.length > 0 && (
            <dl className="sf">
              {metaphors.map(([label, text]) => (
                <div key={label}>
                  <dt>{label}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </section>

      {(all.length > 0 || profile.notesUndisclosed) && (
        <section className="sec jor">
          <div className="wrap">
            <div className="two-h">
              <h2>{flat || !all.length ? 'As notas' : 'A jornada na pele'}</h2>
              <p className="lede">
                {profile.notesUndisclosed && !all.length
                  ? 'A marca não divulga as notas desta fragrância. A descrição vem da leitura da curadoria.'
                  : flat
                    ? 'A marca divulga as notas principais, sem separar saída, coração e fundo.'
                    : 'Perfume é uma história em três tempos. Os horários são médias: pele, clima e quantidade mudam o ritmo.'}
              </p>
            </div>
            {flat ? (
              <NoteList notes={all} wide />
            ) : (
              all.length > 0 && (
                <ol className="jor-l">
                  {PHASES.map(({ name, title }, i) => (
                    <li key={name} style={{ '--c': colors[i] }}>
                      <em>
                        {name} · {times[i]}
                      </em>
                      <h3>{title}</h3>
                      {journey[i] && <p>{journey[i]}</p>}
                      <NoteList notes={layers[i]} />
                    </li>
                  ))}
                </ol>
              )
            )}
          </div>
        </section>
      )}

      {profile.contexts.length > 0 && (
        <section className="sec uso">
          <div className="wrap">
            <div className="two-h">
              <h2>Onde e quando</h2>
              <p className="lede">
                Quanto maior a palavra, melhor o encontro entre o momento e a
                fragrância.
              </p>
            </div>
            <div className="uso-g">
              <Seasons contexts={profile.contexts} />
              <div>
                <ul className="oc">
                  {occasions.map((entry) => (
                    <li key={entry.code} style={{ '--v': entry.score / 100 }}>
                      <b>{entry.name}</b>
                      <em>{contextWord(entry.score)}</em>
                    </li>
                  ))}
                </ul>
                {climate.length > 0 && (
                  <dl className="therm">
                    {climate.map((entry) => (
                      <div key={entry.code}>
                        <dt>{entry.name}</dt>
                        <dd>{contextWord(entry.score)}</dd>
                      </div>
                    ))}
                  </dl>
                )}
              </div>
            </div>
          </div>
        </section>
      )}

      {(profile.axes.length > 0 || profile.projection || profile.fixation) && (
        <section className="sec dna">
          <div className="wrap">
            <div className="two-h">
              <h2>DNA olfativo</h2>
              <p className="lede">Este desenho só existe nesta fragrância.</p>
            </div>
            {profile.axes.length > 0 && (
              <div className="dna-g">
                <Signature axes={profile.axes} color={color} />
                <dl className="dna-m">
                  {profile.axes.map((entry) => (
                    <div key={entry.code} className="meter">
                      <dt>
                        {entry.name}
                        {entry.description && <span>{entry.description}</span>}
                      </dt>
                      <dd>
                        <span className="m-t" aria-hidden="true">
                          <i style={{ width: `${entry.value * 10}%` }} />
                        </span>
                        <span className="m-w">{axisWord(entry.value)}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            )}
            <div className="perf">
              {profile.projection && (
                <div>
                  <h3>Projeção estimada</h3>
                  <p className="sm">
                    A distância em que outras pessoas sentem o perfume.
                  </p>
                  <Presence value={profile.projection} />
                </div>
              )}
              {profile.fixation && (
                <div>
                  <h3>Fixação estimada</h3>
                  <p className="sm">
                    O tempo em que o perfume continua perceptível na pele.
                  </p>
                  <Fixation value={profile.fixation} />
                  <p className="disc">
                    Estimativas da curadoria, não medições de laboratório.
                  </p>
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {profile.references.length > 0 && (
        <section className="sec refs">
          <div className="wrap">
            <div className="two-h">
              <h2>Se você conhece</h2>
              <p className="lede">Uma referência ajuda a imaginar.</p>
            </div>
            <ul>
              {profile.references.map((reference) => (
                <li
                  key={`${reference.name}-${reference.brand}`}
                  className="ref"
                >
                  <b>{reference.name}</b>
                  <span>
                    {[reference.brand, REFERENCE_TEXT[reference.type]]
                      .filter(Boolean)
                      .join(' · ')}
                  </span>
                  {reference.comment}
                </li>
              ))}
            </ul>
            <p className="disc">
              {item.name}
              {item.brand && ` é um produto da ${item.brand},`} sem vínculo com
              as marcas citadas e sem equivalência exata.
            </p>
          </div>
        </section>
      )}
    </>
  );
}

function NoteList({
  notes,
  wide = false,
}: {
  notes: Profile['notes']['saida'];
  wide?: boolean;
}) {
  return (
    <ul className={wide ? 'nch wide' : 'nch'}>
      {notes.map((note) => (
        <li key={note.code} className="nchip">
          <Ingredient
            kind={noteKind(note.code)}
            color={noteColor(note.color)}
            size={34}
          />
          <span>
            <b>{note.name}</b>
            {note.description && <span>{note.description}</span>}
          </span>
        </li>
      ))}
    </ul>
  );
}

function Related({ item, items }: { item: Item; items: Item[] }) {
  const near = similar(item, items);
  const steps = alternatives(item, items);
  if (!near.length && !steps.length) return null;
  return (
    <section className="sec">
      <div className="wrap">
        <h2>Por onde continuar</h2>
        {steps.length > 0 && (
          <ul className="alts">
            {steps.map(({ label, item: other }) => (
              <li key={label}>
                <Link href={`/produto/${other.slug}`}>
                  <em>{label}</em>
                  <Bottle
                    image={other.image}
                    name={other.name}
                    sizes="120px"
                    decorative
                  />
                  <b>{other.name}</b>
                  <span>{brl(mainVariant(other).price)}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        {near.length > 0 && (
          <>
            <h3 className="sub">Com características semelhantes</h3>
            <div className="grid">
              {near.map((other) => (
                <Card key={other.slug} item={other} />
              ))}
            </div>
          </>
        )}
      </div>
    </section>
  );
}
