/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import request from 'supertest';
import { PrismaService } from '../../src/prisma/prisma.service';
import {
  PrototypeCatalogLoader,
  type LoadOutcome,
  type PrototypeProduct,
} from '../../src/modules/catalog/prototype-load/prototype-catalog-loader';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { receiveStock } from './utils/sales-helpers';

// Fase 2, PR-F (ADR-0019, item 5; D8): carga dos 39 produtos do protótipo.
describe('Carga do catálogo do protótipo (integração)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  const { products } = JSON.parse(
    readFileSync(
      resolve(__dirname, '../../prisma/data/prototype-catalog.json'),
      'utf8',
    ),
  ) as { products: PrototypeProduct[] };

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function loadAll(session: Awaited<ReturnType<typeof registerCompany>>) {
    const loader = new PrototypeCatalogLoader(prisma);
    const lines = PrototypeCatalogLoader.lineNames(products);
    const tenant = {
      companyId: session.company.id,
      userId: session.user.id,
      roleName: 'owner',
      permissions: [],
    };
    const outcomes: LoadOutcome[] = [];
    for (const item of products)
      outcomes.push(
        await prisma.withTenant(
          session.company.id,
          () => loader.load(tenant, item, lines.get(item.line)!),
          { timeout: 30_000 },
        ),
      );
    return outcomes;
  }

  const detailBySku = async (token: string, sku: string) => {
    const list = await http()
      .get('/api/v1/catalog/products')
      .query({ page: 1, pageSize: 100, search: sku, status: 'all' })
      .set(auth(token))
      .expect(200);
    const found = (list.body.items ?? list.body).find(
      (product: any) => product.sku === sku,
    );
    return (
      await http()
        .get(`/api/v1/catalog/products/${found.id}`)
        .set(auth(token))
        .expect(200)
    ).body;
  };

  it('o retrato do protótipo tem os 39 produtos', () => {
    expect(products).toHaveLength(39);
    expect(new Set(products.map((item) => item.sku)).size).toBe(39);
  });

  it('enriquece o produto de mesmo SKU sem mexer em preço, custo e estoque; cria os outros inativos; não duplica', async () => {
    const owner = await registerCompany(app);
    const token = owner.accessToken;
    // Asad já existe no ERP: preço da loja R$ 300, estoque 2 a R$ 150.
    const asad = await createProduct(app, token, {
      sku: 'LAT-ASAD-100',
      name: 'Asad Lattafa 100ml',
    });
    const asadVariant = asad.variants[0].id as string;
    await http()
      .post(`/api/v1/catalog/products/${asad.id}/reprice`)
      .set(auth(token))
      .send({ salePrice: 300, reason: 'preço da loja' })
      .expect(201);
    await receiveStock(app, token, asadVariant, 2, 150);

    const outcomes = await loadAll(owner);
    expect(outcomes).toHaveLength(39);
    expect(outcomes.filter((o) => o.action === 'enriched')).toEqual([
      {
        sku: 'LAT-ASAD-100',
        action: 'enriched',
        variantsCreated: 2,
        profile: 'created',
      },
    ]);
    expect(outcomes.every((o) => o.profile === 'created')).toBe(true);

    // Asad: nome, preço, custo e estoque intactos; ganhou conteúdo, tipo,
    // decants e ficha em revisão.
    const enriched = await detailBySku(token, 'LAT-ASAD-100');
    expect(enriched).toMatchObject({
      name: 'Asad Lattafa 100ml',
      status: 'active',
      slug: 'asad',
      gender: 'masculino',
      arabicName: 'أسد',
      shortDescription: 'Pimenta quente sobre âmbar e baunilha.',
      brand: { name: 'Lattafa' },
      fragranceLine: { name: 'Asad' },
    });
    const frasco = enriched.variants.find((v: any) => v.id === asadVariant);
    expect(frasco).toMatchObject({ type: 'frasco', volumeMl: '100' });
    expect(frasco.prices[0]).toMatchObject({
      salePrice: '300',
      costPrice: '150',
    });
    expect(
      enriched.variants
        .filter((v: any) => v.type === 'decant')
        .map((v: any) => [v.skuVariant, v.volumeMl])
        .sort(),
    ).toEqual([
      ['LAT-ASAD-100-D10', '10'],
      ['LAT-ASAD-100-D5', '5'],
    ]);
    const balances = await http()
      .get('/api/v1/inventory/balances')
      .set(auth(token))
      .expect(200);
    const stock = (variantId: string) =>
      Number(
        balances.body.find(
          (b: any) =>
            (b.productVariantId ?? b.productVariant?.id) === variantId,
        )?.quantityAvailable ?? 0,
      );
    expect(stock(asadVariant)).toBe(2);

    const profile = await http()
      .get(`/api/v1/catalog/products/${asad.id}/olfactory-profile`)
      .set(auth(token))
      .expect(200);
    expect(profile.body.profile).toMatchObject({
      status: 'em_revisao',
      fixation: 5,
      projection: 4,
      tagline: 'Pimenta quente sobre âmbar e baunilha.',
      auraColors: ['#8a5a2b', '#4a2c1a', '#b0692a'],
    });
    expect(profile.body.profile.references).toEqual([
      expect.objectContaining({
        type: 'caracteristicas_compartilhadas',
        name: 'Sauvage Elixir',
        brand: 'Dior',
      }),
    ]);
    expect(profile.body.profile.missing).toEqual([]);
    expect(profile.body.profile.notes).toHaveLength(10);

    // Produto novo: inativo, sem estoque, custo zero e preço do protótipo.
    const yara = await detailBySku(token, 'LAT-YARA-100');
    expect(yara).toMatchObject({
      status: 'inactive',
      slug: 'yara',
      gender: 'feminino',
      brand: { name: 'Lattafa' },
    });
    const yaraFrasco = yara.variants.find(
      (v: any) => v.skuVariant === 'LAT-YARA-100',
    );
    expect(yaraFrasco.prices[0]).toMatchObject({
      salePrice: '249.9',
      costPrice: '0',
    });
    expect(stock(yaraFrasco.id)).toBe(0);

    // Loção sem decant; splash sem notas divulgadas.
    const locao = await detailBySku(token, 'AAZ-LOC-YARA');
    expect(locao.variants).toHaveLength(1);
    expect(locao.variants[0]).toMatchObject({ type: 'locao', volumeMl: '45' });

    // Nada sai no canal: produtos novos inativos, nada publicado.
    const published = await prisma.withTenant(owner.company.id, () =>
      prisma.productChannelListing.count({
        where: { companyId: owner.company.id, published: true },
      }),
    );
    expect(published).toBe(0);

    // Rodar de novo não duplica produto, variação nem ficha.
    const again = await loadAll(owner);
    expect(again.every((o) => o.action === 'enriched')).toBe(true);
    expect(again.every((o) => o.variantsCreated === 0)).toBe(true);
    expect(again.every((o) => o.profile === 'kept')).toBe(true);
    const counts = await prisma.withTenant(owner.company.id, () =>
      Promise.all([
        prisma.product.count({ where: { companyId: owner.company.id } }),
        prisma.olfactoryProfile.count({
          where: { companyId: owner.company.id, status: 'em_revisao' },
        }),
      ]),
    );
    expect(counts).toEqual([39, 39]);
  });
});
