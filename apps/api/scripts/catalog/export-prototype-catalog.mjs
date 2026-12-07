// Gera prisma/data/prototype-catalog.json a partir do catálogo do protótipo
// do site (apps/storefront/prototype/src/data/catalog.js, V18, 39 produtos).
// Rodar só quando o protótipo mudar:
//   node scripts/catalog/export-prototype-catalog.mjs
// O JSON é versionado: a carga (load-prototype-catalog.ts) lê só ele.
import { writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const source = resolve(
  here,
  '../../../storefront/prototype/src/data/catalog.js',
);
const target = resolve(here, '../../prisma/data/prototype-catalog.json');
const { PRODUCTS } = await import(pathToFileURL(source).href);

const GENDER = { M: 'masculino', F: 'feminino', U: 'compartilhavel' };
const products = PRODUCTS.map((p) => ({
  key: p.id,
  type: p.type,
  sku: p.sku,
  name: p.name,
  arabicName: p.ar || null,
  brand: p.brand,
  gender: GENDER[p.gender],
  line: p.linha,
  family: p.family ?? null,
  accords: (p.accords ?? []).map(([name, weight]) => ({ name, weight })),
  notes: p.notes,
  flatNotes: p.plana,
  notesUndisclosed: p.semNotas,
  axes: p.dna,
  contexts: p.uso,
  fixation: p.fix,
  projection: p.proj,
  sensations: p.sens ?? [],
  tagline: p.line ?? null,
  story: p.story ?? null,
  persona: p.persona ?? null,
  journey: p.journey ?? ['', '', ''],
  ifItWere: p.sefosse ?? [],
  auraColors: p.aura ?? [],
  references: (p.refs ?? []).map(([name, brand, comment]) => ({
    name,
    brand,
    comment,
  })),
  variants: p.variants.map((v) => ({
    sku: v.sku,
    type: v.type,
    volumeMl: v.ml,
    price: v.listPrice,
  })),
}));

writeFileSync(
  target,
  `${JSON.stringify({ source: 'apps/storefront/prototype (V18)', products }, null, 1)}\n`,
);
console.log(`${products.length} produtos em ${target}`);
