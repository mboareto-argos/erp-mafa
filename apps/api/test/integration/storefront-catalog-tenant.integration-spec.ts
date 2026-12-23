/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import {
  storefrontCatalogResponseSchema,
  storefrontOlfactoryProfilesResponseSchema,
  storefrontProductDetailSchema,
} from '@erp-mafa/storefront-contracts';
import { PrismaService } from '../../src/prisma/prisma.service';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { receiveStock } from './utils/sales-helpers';
import { switchRole } from './utils/role-helpers';

// Fase 2, PR-F (ADR-0008, decisão 5; ADR-0009; ADR-0019, item 6; D10): rotas
// de catálogo do canal. O teste de vazamento percorre todas as chaves de
// todas as respostas do canal.
const FORBIDDEN_KEYS = [
  'costPrice',
  'cost',
  'unitCost',
  'margin',
  'unitCostAtSale',
  'cmvCalculated',
  'cmv',
  'supplier',
  'supplierId',
  'quantityAvailable',
  'quantityReserved',
  'quantityInTransit',
  'stock',
  'stockBalances',
  'balance',
  'minStock',
];

function leakedKeys(value: unknown, path = '$'): string[] {
  if (Array.isArray(value))
    return value.flatMap((item, index) =>
      leakedKeys(item, `${path}[${index}]`),
    );
  if (value && typeof value === 'object')
    return Object.entries(value).flatMap(([key, child]) => [
      ...(FORBIDDEN_KEYS.includes(key) ||
      /cost|margin|supplier|stock|cmv|quantity/i.test(key)
        ? [`${path}.${key}`]
        : []),
      ...leakedKeys(child, `${path}.${key}`),
    ]);
  return [];
}

describe('Catálogo do canal (integração, multiempresa)', () => {
  let app: INestApplication;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());
  let counter = 0;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  async function credential(token: string, scopes = ['catalog:read']) {
    const response = await http()
      .post('/api/v1/integrations/clients')
      .set(auth(token))
      .send({ name: 'Site MAFA', scopes })
      .expect(201);
    return response.body.credential as string;
  }

  const channelList = (key: string) =>
    http().get('/api/v1/storefront/catalog/products').set(auth(key));
  const channelDetail = (key: string, slug: string) =>
    http().get(`/api/v1/storefront/catalog/products/${slug}`).set(auth(key));

  const channelProfiles = (key: string) =>
    http().get('/api/v1/storefront/catalog/olfactory-profiles').set(auth(key));

  const reprice = (token: string, productId: string, body: object) =>
    http()
      .post(`/api/v1/catalog/products/${productId}/reprice`)
      .set(auth(token))
      .send({ reason: 'preço', ...body })
      .expect(201);

  // Frasco de 100 ml (R$ 259,90 na loja, R$ 249,90 no site), decant de 5 ml
  // (R$ 29,90) e um decant de 10 ml tirado do site. Estoque recebido de
  // fornecedor, para existir custo, compra e saldo que não podem vazar.
  async function publishedPerfume(token: string, name = 'Asad') {
    counter += 1;
    const product = await createProduct(app, token, { name });
    const frascoId = product.variants[0].id as string;
    await http()
      .patch(`/api/v1/catalog/products/${product.id}/variants/${frascoId}`)
      .set(auth(token))
      .send({ type: 'frasco', volumeMl: 100 })
      .expect(200);
    await reprice(token, product.id, {
      productVariantId: frascoId,
      salePrice: 259.9,
    });
    await reprice(token, product.id, {
      productVariantId: frascoId,
      salePrice: 249.9,
      channel: 'site',
    });
    const decant = await http()
      .post(`/api/v1/catalog/products/${product.id}/variants`)
      .set(auth(token))
      .send({
        skuVariant: `${product.sku}-D5`,
        type: 'decant',
        volumeMl: 5,
        salePrice: 29.9,
      })
      .expect(201);
    const hidden = await http()
      .post(`/api/v1/catalog/products/${product.id}/variants`)
      .set(auth(token))
      .send({
        skuVariant: `${product.sku}-D10`,
        type: 'decant',
        volumeMl: 10,
        salePrice: 54.9,
      })
      .expect(201);
    await http()
      .put(
        `/api/v1/catalog/products/${product.id}/variants/${hidden.body.id}/channels/site`,
      )
      .set(auth(token))
      .send({ published: false })
      .expect(200);
    await receiveStock(app, token, frascoId, 3, 150);

    const slug = `${name.toLowerCase()}-${counter}-${Date.now()}`;
    await http()
      .patch(`/api/v1/catalog/products/${product.id}`)
      .set(auth(token))
      .send({
        slug,
        shortDescription: 'Pimenta quente sobre âmbar e baunilha.',
        longDescription: 'Entra como quem não pede licença.',
        gender: 'masculino',
        arabicName: 'أسد',
      })
      .expect(200);
    await http()
      .post(`/api/v1/catalog/products/${product.id}/images`)
      .set(auth(token))
      .send({ url: `/uploads/teste/${slug}.jpg`, role: 'frasco' })
      .expect(201);
    await http()
      .put(`/api/v1/catalog/products/${product.id}/channels/site`)
      .set(auth(token))
      .send({ published: true, featured: true, position: 1 })
      .expect(200);
    return {
      product,
      slug,
      frascoId,
      decantId: decant.body.id as string,
      hiddenId: hidden.body.id as string,
    };
  }

  async function saveProfile(token: string, productId: string) {
    const response = await http()
      .get('/api/v1/catalog/olfactory-terms')
      .set(auth(token))
      .expect(200);
    const list = response.body as { id: string; kind: string; code: string }[];
    const of = (kind: string) => list.filter((term) => term.kind === kind);
    const code = (kind: string, value: string) =>
      list.find((term) => term.kind === kind && term.code === value)!.id;
    await http()
      .put(`/api/v1/catalog/products/${productId}/olfactory-profile`)
      .set(auth(token))
      .send({
        familyId: code('family', 'ambarado'),
        fixation: 5,
        projection: 4,
        notesUndisclosed: false,
        tagline: 'Pimenta quente sobre âmbar e baunilha.',
        story: 'Entra como quem não pede licença.',
        persona: 'Para quem tem presença.',
        journeyTop: 'Pimenta e abacaxi.',
        journeyHeart: 'O café aparece.',
        journeyBase: 'Âmbar e baunilha.',
        ifFabric: 'Couro escovado',
        ifHour: '22h',
        ifPlace: 'Um carro em silêncio',
        ifSound: 'Baixo',
        auraColors: ['#8a5a2b'],
        notes: [
          { termId: code('note', 'pimenta_preta'), layer: 'saida' },
          { termId: code('note', 'cafe'), layer: 'coracao' },
          { termId: code('note', 'baunilha'), layer: 'fundo' },
        ],
        accords: [{ termId: code('accord', 'ambar'), weight: 85 }],
        axes: of('axis').map((term, index) => ({
          termId: term.id,
          value: index,
        })),
        contexts: of('context').map((term, index) => ({
          termId: term.id,
          score: index * 5,
        })),
        sensations: [code('sensation', 'presenca')],
        references: [
          {
            type: 'similaridade_validada',
            name: 'Sauvage Elixir',
            brand: 'Dior',
            comment: 'Contraste entre especiarias e âmbar.',
          },
        ],
      })
      .expect(200);
  }

  it('lista só o publicado, com preço do site, variações visíveis e sem nenhum campo interno', async () => {
    const { accessToken: token } = await registerCompany(app);
    const key = await credential(token);
    const { slug, frascoId, decantId, hiddenId } =
      await publishedPerfume(token);
    // Rascunho: ativo, com preço, mas não publicado.
    const draft = await createProduct(app, token, { name: 'Rascunho' });
    await reprice(token, draft.id, { salePrice: 99.9 });

    const list = await channelList(key).expect(200);
    expect(() =>
      storefrontCatalogResponseSchema.parse(list.body),
    ).not.toThrow();
    expect(list.body.items).toHaveLength(1);
    const [item] = list.body.items;
    expect(item).toMatchObject({
      slug,
      name: 'Asad',
      arabicName: 'أسد',
      gender: 'masculino',
      featured: true,
      family: null,
      image: { role: 'frasco', alt: null },
    });
    expect(item.variants).toEqual([
      {
        id: frascoId,
        sku: expect.any(String),
        type: 'frasco',
        volumeMl: '100',
        price: '249.9',
        // Fase 3, PR-C: sem promoção, sem "de/por".
        referencePrice: null,
        promotionEndsAt: null,
        // Fase 3, PR-D: só o estado, nunca o saldo.
        availability: 'available',
        // Fase 5, PR-B: prazo da empresa; nulo quando indisponível.
        delivery: { minBusinessDays: 5, maxBusinessDays: 10 },
        maxPerOrder: 3,
      },
      {
        id: decantId,
        sku: expect.any(String),
        type: 'decant',
        volumeMl: '5',
        price: '29.9',
        // Fase 3, PR-C: sem promoção, sem "de/por".
        referencePrice: null,
        promotionEndsAt: null,
        availability: 'unavailable',
        delivery: null,
        maxPerOrder: 3,
      },
    ]);
    expect(JSON.stringify(list.body)).not.toContain(hiddenId);

    const detail = await channelDetail(key, slug).expect(200);
    expect(() =>
      storefrontProductDetailSchema.parse(detail.body),
    ).not.toThrow();
    expect(detail.body).toMatchObject({
      longDescription: 'Entra como quem não pede licença.',
      olfactory: null,
    });
    expect(detail.body.images).toHaveLength(1);

    // Não publicado, inexistente ou fora do formato: 404 igual.
    await channelDetail(key, 'rascunho').expect(404);
    await channelDetail(key, 'Nao_Existe').expect(404);

    // Teste de vazamento (ADR-0008, critério de validação; ADR-0009).
    const ping = await http()
      .get('/api/v1/storefront/ping')
      .set(auth(key))
      .expect(200);
    for (const body of [ping.body, list.body, detail.body])
      expect(leakedKeys(body)).toEqual([]);
    // O próprio verificador pega um campo interno.
    expect(
      leakedKeys({ items: [{ variants: [{ costPrice: '150' }] }] }),
    ).toEqual(['$.items[0].variants[0].costPrice']);
  });

  it('só a ficha aprovada sai; referências só com a liberação, que é do proprietário e começa desligada', async () => {
    const owner = await registerCompany(app);
    const key = await credential(owner.accessToken);
    const { product, slug } = await publishedPerfume(owner.accessToken);

    // Ficha salva, em revisão: não sai.
    await saveProfile(owner.accessToken, product.id);
    let detail = await channelDetail(key, slug).expect(200);
    // Salva, mas em revisão.
    expect(detail.body.olfactory).toBeNull();
    expect((await channelList(key)).body.items[0].family).toBeNull();

    await http()
      .post(`/api/v1/catalog/products/${product.id}/olfactory-profile/approve`)
      .set(auth(owner.accessToken))
      .expect(201);
    detail = await channelDetail(key, slug).expect(200);
    expect(detail.body.olfactory).toMatchObject({
      family: { code: 'ambarado', name: 'Ambarado' },
      fixation: 5,
      projection: 4,
      notes: {
        saida: [expect.objectContaining({ code: 'pimenta_preta' })],
        coracao: [expect.objectContaining({ code: 'cafe' })],
        fundo: [expect.objectContaining({ code: 'baunilha' })],
      },
      accords: [{ code: 'ambar', name: 'Âmbar', weight: 85 }],
      sensations: [expect.objectContaining({ code: 'presenca' })],
      editorial: {
        tagline: 'Pimenta quente sobre âmbar e baunilha.',
        journey: { top: 'Pimenta e abacaxi.' },
        ifItWere: { fabric: 'Couro escovado' },
        auraColors: ['#8a5a2b'],
      },
      // Liberação desligada: nenhuma referência, mesmo com a ficha aprovada.
      references: [],
    });
    expect(detail.body.olfactory.axes).toHaveLength(8);
    expect(detail.body.olfactory.contexts).toHaveLength(13);
    expect((await channelList(key)).body.items[0].family).toEqual({
      code: 'ambarado',
      name: 'Ambarado',
    });

    const settings = await http()
      .get('/api/v1/integrations/settings')
      .set(auth(owner.accessToken))
      .expect(200);
    expect(settings.body).toEqual({ publishOlfactoryReferences: false });

    // Administrador não libera (manage_integrations é só do proprietário).
    const admin = await switchRole(app, owner, 'admin');
    await http()
      .patch('/api/v1/integrations/settings')
      .set(auth(admin))
      .send({ publishOlfactoryReferences: true })
      .expect(403);
    const ownerToken = await switchRole(app, owner, 'owner');

    await http()
      .patch('/api/v1/integrations/settings')
      .set(auth(ownerToken))
      .send({ publishOlfactoryReferences: true })
      .expect(200);
    detail = await channelDetail(key, slug).expect(200);
    expect(detail.body.olfactory.references).toEqual([
      {
        type: 'similaridade_validada',
        name: 'Sauvage Elixir',
        brand: 'Dior',
        comment: 'Contraste entre especiarias e âmbar.',
      },
    ]);
    expect(leakedKeys(detail.body)).toEqual([]);

    const prisma = app.get(PrismaService);
    const audit = await prisma.withTenant(owner.company.id, () =>
      prisma.auditLog.findFirst({
        where: {
          companyId: owner.company.id,
          action: 'company.channel_settings_updated',
        },
      }),
    );
    expect(audit).toMatchObject({
      userId: owner.user.id,
      afterData: { publishOlfactoryReferences: true },
    });

    // Editar a ficha devolve para revisão: sai do canal de novo.
    await saveProfile(ownerToken, product.id);
    detail = await channelDetail(key, slug).expect(200);
    expect(detail.body.olfactory).toBeNull();
  });

  // Fase 5, PR-B: a ficha de todos os produtos numa consulta só.
  it('fichas em lista: só aprovadas de produtos que estão na lista, iguais às do detalhe', async () => {
    const { accessToken: token } = await registerCompany(app);
    const key = await credential(token);
    const approved = await publishedPerfume(token, 'Asad');
    const inReview = await publishedPerfume(token, 'Yara');
    const unpublished = await publishedPerfume(token, 'Fakhar');
    for (const { product } of [approved, inReview, unpublished])
      await saveProfile(token, product.id);
    for (const { product } of [approved, unpublished])
      await http()
        .post(
          `/api/v1/catalog/products/${product.id}/olfactory-profile/approve`,
        )
        .set(auth(token))
        .expect(201);
    await http()
      .put(`/api/v1/catalog/products/${unpublished.product.id}/channels/site`)
      .set(auth(token))
      .send({ published: false })
      .expect(200);

    const response = await channelProfiles(key).expect(200);
    expect(() =>
      storefrontOlfactoryProfilesResponseSchema.parse(response.body),
    ).not.toThrow();
    const detail = await channelDetail(key, approved.slug).expect(200);
    expect(response.body.items).toEqual([
      { slug: approved.slug, olfactory: detail.body.olfactory },
    ]);
    // Referências só com a liberação ligada.
    expect(response.body.items[0].olfactory.references).toEqual([]);
    await http()
      .patch('/api/v1/integrations/settings')
      .set(auth(token))
      .send({ publishOlfactoryReferences: true })
      .expect(200);
    const released = await channelProfiles(key).expect(200);
    expect(released.body.items[0].olfactory.references).toHaveLength(1);
    expect(leakedKeys(released.body)).toEqual([]);
  });

  it('isolamento entre empresas, escopo e tipo de token', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const { product, slug } = await publishedPerfume(a.accessToken);
    const keyA = await credential(a.accessToken);
    const keyB = await credential(b.accessToken);

    expect((await channelList(keyA).expect(200)).body.items).toHaveLength(1);
    // A credencial de B não vê o catálogo de A.
    expect((await channelList(keyB).expect(200)).body.items).toEqual([]);
    await channelDetail(keyB, slug).expect(404);

    // Fase 5, PR-B: a rota das fichas segue as mesmas regras.
    await saveProfile(a.accessToken, product.id);
    await http()
      .post(`/api/v1/catalog/products/${product.id}/olfactory-profile/approve`)
      .set(auth(a.accessToken))
      .expect(201);
    expect((await channelProfiles(keyA).expect(200)).body.items).toHaveLength(
      1,
    );
    expect((await channelProfiles(keyB).expect(200)).body.items).toEqual([]);
    await channelProfiles(a.accessToken).expect(401);

    // Token de usuário não abre rota de canal.
    await channelList(a.accessToken).expect(401);
    // Credencial sem catalog:read recebe 403.
    const ordersOnly = await credential(a.accessToken, ['orders:read']);
    await channelList(ordersOnly).expect(403);
    await channelProfiles(ordersOnly).expect(403);
    await channelDetail(ordersOnly, slug).expect(403);
  });
});
