import type { Metadata } from 'next';
import Link from 'next/link';
import { CatalogControls } from '@/components/catalog-controls';
import { Card, Empty, Head } from '@/components/ui';
import {
  browse,
  filterGroups,
  readSelection,
  type RawParams,
} from '@/lib/catalog/filters';
import { search } from '@/lib/catalog/search';
import { getShowcaseOrNull } from '@/lib/server/catalog';

export const metadata: Metadata = {
  title: 'Fragrâncias',
  description:
    'Perfumes árabes, body splashes, sprays e loções. Busque por aroma, ocasião ou sensação.',
  // Busca e filtros são a mesma página para os buscadores.
  alternates: { canonical: '/catalogo' },
};

const EXAMPLES = [
  'Doce e feminino',
  'Masculino para trabalhar',
  'Fresco para o verão',
  'Para encontros à noite',
  'Body splash floral',
  'Loção de baunilha',
  'Fresco até R$ 250',
  'Chama atenção',
];

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<RawParams>;
}) {
  const params = await searchParams;
  const items = await getShowcaseOrNull();
  const head = (
    <Head
      title="Fragrâncias"
      lede="Escreva do seu jeito ou use os filtros. Os dois funcionam juntos."
    />
  );
  if (!items?.length)
    return (
      <div className="wrap page">
        {head}
        {items ? (
          <Empty title="A seleção está chegando">
            Os primeiros produtos aparecem aqui em breve.
          </Empty>
        ) : (
          <Empty
            title="O catálogo não abriu agora"
            // Recarrega de verdade: a mesma rota pelo Link viria do navegador.
            actions={
              <a href="/catalogo" className="btn solid">
                Tentar de novo
              </a>
            }
          >
            É um problema nosso, não seu. Espere um minuto e tente de novo.
          </Empty>
        )}
      </div>
    );

  const groups = filterGroups(items);
  const selection = readSelection(params, groups);
  const result = browse(items, selection);
  const hasFilters = Object.keys(selection.filters).length > 0;
  return (
    <div className="wrap page">
      {head}
      <CatalogControls
        selection={selection}
        groups={groups}
        // Só exemplos que encontram algo na seleção de hoje.
        examples={EXAMPLES.filter((text) => {
          const found = search(text, items);
          return found.exact && found.items.length > 0;
        })}
        count={result.items.length}
      >
        {result.understood.length > 0 && (
          <p className="und">
            Entendemos:{' '}
            {result.understood.map((text) => (
              <b key={text}>{text}</b>
            ))}
          </p>
        )}
        {!result.exact && result.items.length > 0 && (
          <p className="disc">
            Nenhum produto atende a tudo ao mesmo tempo. Estes são os mais
            próximos.
          </p>
        )}
        {result.items.length > 0 ? (
          <div className="grid">
            {result.items.map((item, i) => (
              <Card
                key={item.slug}
                item={item}
                heading="h2"
                eager={i < 4}
                reasons={result.reasons[item.slug]}
              />
            ))}
          </div>
        ) : (
          <Empty
            title="Nada por aqui"
            actions={
              <Link href="/catalogo" className="btn solid" scroll={false}>
                Recomeçar
              </Link>
            }
          >
            {hasFilters
              ? 'A combinação ficou estreita demais. Tire um filtro ou descreva de outro jeito.'
              : `Não encontramos “${selection.query}”. Tente um aroma, uma ocasião ou uma marca.`}
          </Empty>
        )}
      </CatalogControls>
    </div>
  );
}
