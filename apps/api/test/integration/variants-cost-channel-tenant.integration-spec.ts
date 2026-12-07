/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { createPaymentMethod, receiveStock } from './utils/sales-helpers';

// Fase 2, PR-B (ADR-0009, ADR-0018, ADR-0019; decisões D1, D3 e D4):
// variações gerenciáveis, custo e preço por variação e preço próprio do site.
describe('Variações, custo por variação e preço por canal (integração)', () => {
  let app: INestApplication;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  // Perfume com frasco de 100 ml (variação original, agora com tipo) e um
  // decant de 5 ml.
  async function perfumeWithDecant(token: string) {
    const product = await createProduct(app, token, { name: 'Asad' });
    const frascoId = product.variants[0].id as string;
    await http()
      .patch(`/api/v1/catalog/products/${product.id}/variants/${frascoId}`)
      .set(auth(token))
      .send({ type: 'frasco', volumeMl: 100 })
      .expect(200);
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
    return { product, frascoId, decantId: decant.body.id as string };
  }

  async function sell(
    token: string,
    paymentMethodId: string,
    productVariantId: string,
    unitPrice: number,
  ) {
    const sale = await http()
      .post('/api/v1/sales')
      .set(auth(token))
      .send({
        channel: 'presencial',
        items: [{ productVariantId, quantity: 1, unitPrice }],
      })
      .expect(201);
    const confirmed = await http()
      .post(`/api/v1/sales/${sale.body.id}/confirm`)
      .set(auth(token))
      .send({ payments: [{ paymentMethodId, amount: unitPrice }] })
      .expect(201);
    return confirmed.body;
  }

  it('custo médio por variação: o frasco e o decant do mesmo produto não se misturam', async () => {
    const session = await registerCompany(app);
    const token = session.accessToken;
    const { product, frascoId, decantId } = await perfumeWithDecant(token);
    const paymentMethod = await createPaymentMethod(app, token);

    await receiveStock(app, token, frascoId, 2, 200);
    await receiveStock(app, token, decantId, 10, 15);
    await receiveStock(app, token, frascoId, 2, 300);

    const detail = await http()
      .get(`/api/v1/catalog/products/${product.id}`)
      .set(auth(token))
      .expect(200);
    const byId = Object.fromEntries(
      detail.body.variants.map((variant: any) => [variant.id, variant]),
    );
    expect(byId[frascoId]).toMatchObject({ type: 'frasco', volumeMl: '100' });
    expect(byId[frascoId].prices[0].costPrice).toBe('250');
    expect(byId[decantId].prices[0]).toMatchObject({
      costPrice: '15',
      salePrice: '29.9',
    });

    const decantSale = await sell(token, paymentMethod.id, decantId, 29.9);
    expect(decantSale.items[0].unitCostAtSale).toBe('15');
    const frascoSale = await sell(token, paymentMethod.id, frascoId, 400);
    expect(frascoSale.items[0].unitCostAtSale).toBe('250');
  });

  it('kit com um decant como peça usa o custo do decant', async () => {
    const session = await registerCompany(app);
    const token = session.accessToken;
    const { decantId } = await perfumeWithDecant(token);
    const paymentMethod = await createPaymentMethod(app, token);
    await receiveStock(app, token, decantId, 10, 15);
    const kit = await createProduct(app, token, { name: 'Kit decants' });
    await http()
      .put(`/api/v1/kits/${kit.id}`)
      .set(auth(token))
      .send({
        mode: 'on_demand',
        components: [{ productVariantId: decantId, quantity: 2 }],
      })
      .expect(200);

    const sale = await sell(token, paymentMethod.id, kit.variants[0].id, 50);
    expect(sale.items[0].unitCostAtSale).toBe('30');
  });

  it('cria variação só com tipo e volume, SKU e código de barras livres, e nunca em kit', async () => {
    const session = await registerCompany(app);
    const token = session.accessToken;
    const product = await createProduct(app, token);
    const create = (body: object, productId = product.id) =>
      http()
        .post(`/api/v1/catalog/products/${productId}/variants`)
        .set(auth(token))
        .send(body);

    const needsType = await create({
      skuVariant: 'X-D5',
      type: 'decant',
      volumeMl: 5,
    }).expect(400);
    expect(needsType.body.error.code).toBe('VARIANT_DEFAULT_NEEDS_TYPE');

    await http()
      .patch(
        `/api/v1/catalog/products/${product.id}/variants/${product.variants[0].id}`,
      )
      .set(auth(token))
      .send({ type: 'frasco', volumeMl: 100 })
      .expect(200);

    const invalid = await create({
      skuVariant: 'X-D5',
      type: 'amostra',
      volumeMl: 0,
    }).expect(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const skuTaken = await create({
      skuVariant: product.sku,
      type: 'decant',
      volumeMl: 5,
    }).expect(409);
    expect(skuTaken.body.error.code).toBe('SKU_IN_USE');

    await create({
      skuVariant: `${product.sku}-D5`,
      type: 'decant',
      volumeMl: 5,
      barcode: `789${Date.now()}`,
    }).expect(201);

    const kit = await createProduct(app, token);
    await http()
      .put(`/api/v1/kits/${kit.id}`)
      .set(auth(token))
      .send({
        mode: 'on_demand',
        components: [{ productVariantId: product.variants[0].id, quantity: 1 }],
      })
      .expect(200);
    const kitVariant = await create(
      { skuVariant: `${kit.sku}-B`, type: 'frasco', volumeMl: 50 },
      kit.id,
    ).expect(400);
    expect(kitVariant.body.error.code).toBe('KIT_VARIANTS_NOT_ALLOWED');
  });

  it('variação inativa sai de venda, compra e kit; a última ativa não pode ser inativada', async () => {
    const session = await registerCompany(app);
    const token = session.accessToken;
    const { product, frascoId, decantId } = await perfumeWithDecant(token);
    const path = `/api/v1/catalog/products/${product.id}/variants`;

    await http()
      .patch(`${path}/${decantId}/deactivate`)
      .set(auth(token))
      .expect(200);
    const last = await http()
      .patch(`${path}/${frascoId}/deactivate`)
      .set(auth(token))
      .expect(400);
    expect(last.body.error.code).toBe('VARIANT_LAST_ACTIVE');

    const sale = await http()
      .post('/api/v1/sales')
      .set(auth(token))
      .send({
        channel: 'presencial',
        items: [{ productVariantId: decantId, quantity: 1, unitPrice: 10 }],
      })
      .expect(400);
    expect(sale.body.error.code).toBe('INVALID_PRODUCT_VARIANT');
    const purchase = await http()
      .post('/api/v1/purchasing/purchases')
      .set(auth(token))
      .send({
        items: [
          {
            productVariantId: decantId,
            quantity: 1,
            unitCostOriginCurrency: 10,
          },
        ],
      })
      .expect(400);
    expect(purchase.body.error.code).toBe('INVALID_PRODUCT_VARIANT');
    const kit = await createProduct(app, token);
    const kitSave = await http()
      .put(`/api/v1/kits/${kit.id}`)
      .set(auth(token))
      .send({
        mode: 'on_demand',
        components: [{ productVariantId: decantId, quantity: 1 }],
      })
      .expect(400);
    expect(kitSave.body.error.code).toBe('INVALID_KIT_COMPONENT');

    const back = await http()
      .patch(`${path}/${decantId}/reactivate`)
      .set(auth(token))
      .expect(200);
    expect(back.body.status).toBe('active');
  });

  it('preço por variação e preço próprio do site, sem mexer no custo nem no preço da loja', async () => {
    const session = await registerCompany(app);
    const token = session.accessToken;
    const { product, frascoId, decantId } = await perfumeWithDecant(token);
    await receiveStock(app, token, decantId, 4, 15);
    const reprice = (body: object) =>
      http()
        .post(`/api/v1/catalog/products/${product.id}/reprice`)
        .set(auth(token))
        .send({ reason: 'teste', ...body });

    const ambiguous = await reprice({ salePrice: 300 }).expect(400);
    expect(ambiguous.body.error.code).toBe('VARIANT_REQUIRED');

    await reprice({ salePrice: 300, productVariantId: frascoId }).expect(201);
    await reprice({
      salePrice: 34.9,
      productVariantId: decantId,
      channel: 'site',
    }).expect(201);

    const variant = async (id: string) => {
      const detail = await http()
        .get(`/api/v1/catalog/products/${product.id}`)
        .set(auth(token))
        .expect(200);
      return detail.body.variants.find((v: any) => v.id === id);
    };
    const decant = await variant(decantId);
    expect(decant.prices[0]).toMatchObject({
      salePrice: '29.9',
      costPrice: '15',
    });
    expect(decant.sitePrice.salePrice).toBe('34.9');
    const frasco = await variant(frascoId);
    expect(frasco.prices[0].salePrice).toBe('300');
    expect(frasco.sitePrice).toBeNull();

    const cleared = await http()
      .delete(
        `/api/v1/catalog/products/${product.id}/variants/${decantId}/site-price`,
      )
      .set(auth(token))
      .expect(200);
    expect(cleared.body.sitePrice).toBeNull();
    expect(cleared.body.prices[0].costPrice).toBe('15');
  });

  it('outra empresa não cria, não edita nem inativa variação de um produto alheio', async () => {
    const owner = await registerCompany(app);
    const other = await registerCompany(app);
    const { product, decantId } = await perfumeWithDecant(owner.accessToken);
    const path = `/api/v1/catalog/products/${product.id}/variants`;

    await http()
      .post(path)
      .set(auth(other.accessToken))
      .send({ skuVariant: 'INVASOR', type: 'decant', volumeMl: 10 })
      .expect(404);
    await http()
      .patch(`${path}/${decantId}`)
      .set(auth(other.accessToken))
      .send({ skuVariant: 'INVASOR' })
      .expect(404);
    await http()
      .patch(`${path}/${decantId}/deactivate`)
      .set(auth(other.accessToken))
      .expect(404);
    await http()
      .post(`/api/v1/catalog/products/${product.id}/reprice`)
      .set(auth(other.accessToken))
      .send({ salePrice: 1, reason: 'x', productVariantId: decantId })
      .expect(404);
  });
});
