import { axis, mainVariant, productType, type Item } from './model';

const fits = (a: Item, b: Item) =>
  !a.gender ||
  !b.gender ||
  a.gender === 'compartilhavel' ||
  b.gender === 'compartilhavel' ||
  a.gender === b.gender;

/** Distância entre as fichas; sem ficha dos dois lados, não há comparação. */
function distance(a: Item, b: Item) {
  if (!a.profile || !b.profile) return null;
  const pairs = a.profile.axes.flatMap(({ code, value }) => {
    const other = axis(b.profile, code);
    return other === null ? [] : [(value - other) ** 2];
  });
  if (!pairs.length) return null;
  return Math.sqrt(pairs.reduce((sum, value) => sum + value, 0));
}

function neighbours(item: Item, items: Item[]) {
  return items
    .filter(
      (other) =>
        other.slug !== item.slug &&
        productType(other) === productType(item) &&
        (!item.line || other.line !== item.line) &&
        fits(item, other),
    )
    .flatMap((other) => {
      const value = distance(item, other);
      return value === null ? [] : [{ other, value }];
    })
    .sort((a, b) => a.value - b.value)
    .map(({ other }) => other);
}

export const similar = (item: Item, items: Item[], count = 3) =>
  neighbours(item, items).slice(0, count);

/** Mesma fragrância em outro formato (splash, loção…). */
export const sameLine = (item: Item, items: Item[]) =>
  item.line
    ? items.filter(
        (other) => other.slug !== item.slug && other.line === item.line,
      )
    : [];

/** Um passo para o lado: mais fresca, mais intensa, mais barata. */
export function alternatives(item: Item, items: Item[]) {
  const near = neighbours(item, items);
  const gain = (other: Item, code: string) =>
    (axis(other.profile, code) ?? 0) - (axis(item.profile, code) ?? 0);
  const price = (entry: Item) => Number(mainVariant(entry).price);
  const seen = new Set<string>();
  return (
    [
      ['Mais fresca', (o: Item) => gain(o, 'fresco') >= 2],
      ['Mais intensa', (o: Item) => gain(o, 'intenso') >= 1],
      ['Por menos', (o: Item) => price(o) <= price(item) - 30],
    ] as const
  ).flatMap(([label, test]) => {
    const found = near.find((other) => !seen.has(other.slug) && test(other));
    if (!found) return [];
    seen.add(found.slug);
    return [{ label, item: found }];
  });
}
