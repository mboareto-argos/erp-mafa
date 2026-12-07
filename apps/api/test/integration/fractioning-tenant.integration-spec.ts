/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument, @typescript-eslint/no-unsafe-return, @typescript-eslint/no-unsafe-call -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import { createPaymentMethod, receiveStock } from './utils/sales-helpers';
import { switchRole } from './utils/role-helpers';

// Fase 2, PR-E (ADR-0006; decisão D5): decants por fracionamento.
describe('Fracionamento de decants (integração)', () => {
  let app: INestApplication;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });
  const http = () => request(app.getHttpServer());

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  // Frasco de 100 ml que custou R$ 150 (R$ 1,50 por ml) e decant de 5 ml.
  async function perfume(token: string) {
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
    await receiveStock(app, token, frascoId, 2, 150);
    return { product, frascoId, decantId: decant.body.id as string };
  }

  const balances = async (token: string) => {
    const response = await http()
      .get('/api/v1/inventory/balances')
      .set(auth(token))
      .expect(200);
    return Object.fromEntries(
      response.body.map((balance: any) => [
        balance.productVariantId ?? balance.productVariant.id,
        Number(balance.quantityAvailable),
      ]),
    );
  };

  const openBottle = (token: string, productVariantId: string) =>
    http()
      .post('/api/v1/inventory/fractioning/bottles')
      .set(auth(token))
      .send({ productVariantId });

  const fraction = (token: string, bottleId: string, body: object) =>
    http()
      .post(`/api/v1/inventory/fractioning/bottles/${bottleId}/fraction`)
      .set(auth(token))
      .send(body);

  const reverse = (token: string, operationId: string, quantity: number) =>
    http()
      .post(`/api/v1/inventory/fractioning/operations/${operationId}/reverse`)
      .set(auth(token))
      .send({ quantity });

  it('exemplo do ADR-0006: 100 ml em 10 decants de 5 ml com 5 ml de perda', async () => {
    const { accessToken: token } = await registerCompany(app);
    const { product, frascoId, decantId } = await perfume(token);

    const bottle = await openBottle(token, frascoId).expect(201);
    expect(bottle.body).toMatchObject({
      originalMl: '100',
      remainingMl: '100',
      unitCost: '150',
    });
    let stock = await balances(token);
    expect(stock[frascoId]).toBe(1);

    const result = await fraction(token, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 10,
      lossMl: 5,
      lossReason: 'Respingo ao envasar',
    }).expect(201);
    expect(result.body.bottle).toMatchObject({
      remainingMl: '45',
      status: 'open',
    });
    expect(result.body.operation).toMatchObject({
      quantity: 10,
      volumeMl: '55',
      lossMl: '5',
      unitCost: '7.5',
      lossCost: '7.5',
    });

    stock = await balances(token);
    expect(stock[frascoId]).toBe(1);
    expect(stock[decantId]).toBe(10);

    // Custo: 10 decants (75) + perda (7,50) + restante (45 ml × 1,50 = 67,50)
    // = custo do frasco (150).
    const decants = 10 * Number(result.body.operation.unitCost);
    const loss = Number(result.body.operation.lossCost);
    const remaining = 45 * (150 / 100);
    expect(decants + loss + remaining).toBeCloseTo(150, 4);

    // O custo médio do decant passa a ser o do fracionamento.
    const detail = await http()
      .get(`/api/v1/catalog/products/${product.id}`)
      .set(auth(token))
      .expect(200);
    const decantVariant = detail.body.variants.find(
      (variant: any) => variant.id === decantId,
    );
    expect(decantVariant.prices[0].costPrice).toBe('7.5');

    // Histórico: cada passo com origem "fractioning".
    const movements = await http()
      .get('/api/v1/inventory/movements')
      .query({ productVariantIds: `${frascoId},${decantId}` })
      .set(auth(token))
      .expect(200);
    const fractioning = movements.body.filter(
      (movement: any) => movement.originType === 'fractioning',
    );
    expect(
      fractioning
        .map((movement: any) => [
          movement.productVariantId,
          Number(movement.quantity),
        ])
        .sort(),
    ).toEqual(
      [
        [frascoId, -1],
        [decantId, 10],
      ].sort(),
    );

    const list = await http()
      .get(`/api/v1/inventory/fractioning/products/${product.id}`)
      .set(auth(token))
      .expect(200);
    expect(list.body[0]).toMatchObject({ remainingMl: '45', status: 'open' });
    expect(list.body[0].operations[0]).toMatchObject({
      lossReason: 'Respingo ao envasar',
      reversible: 10,
    });
  });

  it('reverte decants em estoque e recusa o decant já vendido', async () => {
    const { accessToken: token } = await registerCompany(app);
    const { frascoId, decantId } = await perfume(token);
    const paymentMethod = await createPaymentMethod(app, token);
    const bottle = await openBottle(token, frascoId).expect(201);
    const done = await fraction(token, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 3,
      lossMl: 0,
    }).expect(201);
    const operationId = done.body.operation.id;

    // Vende 2 dos 3 decants: só 1 ainda pode voltar ao frasco.
    for (let sold = 0; sold < 2; sold += 1) {
      const sale = await http()
        .post('/api/v1/sales')
        .set(auth(token))
        .send({
          channel: 'presencial',
          items: [{ productVariantId: decantId, quantity: 1, unitPrice: 29.9 }],
        })
        .expect(201);
      await http()
        .post(`/api/v1/sales/${sale.body.id}/confirm`)
        .set(auth(token))
        .send({
          payments: [{ paymentMethodId: paymentMethod.id, amount: 29.9 }],
        })
        .expect(201);
    }
    const refused = await reverse(token, operationId, 2).expect(409);
    expect(refused.body.error.code).toBe('DECANT_ALREADY_SOLD');

    const reversed = await reverse(token, operationId, 1).expect(201);
    expect(reversed.body.bottle.remainingMl).toBe('90');
    expect(reversed.body.operation).toMatchObject({
      type: 'reversal',
      quantity: 1,
      volumeMl: '-5',
    });
    expect((await balances(token))[decantId]).toBe(0);

    // A operação não pode ser revertida além do que gerou.
    const exceeded = await reverse(token, operationId, 3).expect(409);
    expect(exceeded.body.error.code).toBe('FRACTIONING_NOT_REVERSIBLE');
  });

  it('recusa volume acima do restante, origem errada e destino errado; esgota o frasco', async () => {
    const { accessToken: token } = await registerCompany(app);
    const { frascoId, decantId } = await perfume(token);

    // Abrir o decant como se fosse frasco é recusado.
    expect(
      (await openBottle(token, decantId).expect(400)).body.error.code,
    ).toBe('NOT_A_BOTTLE');

    const bottle = await openBottle(token, frascoId).expect(201);
    const tooMuch = await fraction(token, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 20,
      lossMl: 1,
      lossReason: 'Respingo',
    }).expect(400);
    expect(tooMuch.body.error.code).toBe('VOLUME_INSUFFICIENT');

    // O frasco como destino é recusado (só decant).
    const wrongTarget = await fraction(token, bottle.body.id, {
      decantVariantId: frascoId,
      quantity: 1,
      lossMl: 0,
    }).expect(400);
    expect(wrongTarget.body.error.code).toBe('INVALID_DECANT');

    // Perda sem motivo é recusada (D5: perda informada a cada operação).
    await fraction(token, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 1,
      lossMl: 2,
    }).expect(400);

    // 19 decants (95 ml) e o resto descartado como perda: frasco esgotado.
    await fraction(token, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 19,
      lossMl: 0,
    }).expect(201);
    const discarded = await fraction(token, bottle.body.id, {
      quantity: 0,
      lossMl: 5,
      lossReason: 'Fim do frasco',
    }).expect(201);
    expect(discarded.body.bottle).toMatchObject({
      remainingMl: '0',
      status: 'exhausted',
    });
    expect(discarded.body.operation.lossCost).toBe('7.5');
    const closed = await fraction(token, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 1,
      lossMl: 0,
    }).expect(409);
    expect(closed.body.error.code).toBe('BOTTLE_EXHAUSTED');
  });

  it('embalagem cadastrada entra no custo do decant e sai do estoque', async () => {
    const { accessToken: token } = await registerCompany(app);
    const { frascoId, decantId } = await perfume(token);
    const vial = await createProduct(app, token, { name: 'Frasquinho 5 ml' });
    const vialId = vial.variants[0].id as string;
    await receiveStock(app, token, vialId, 10, 2);

    const bottle = await openBottle(token, frascoId).expect(201);
    const done = await fraction(token, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 4,
      lossMl: 0,
      packagingVariantIds: [vialId],
    }).expect(201);
    // 5 ml × R$ 1,50 + frasquinho R$ 2,00.
    expect(done.body.operation.unitCost).toBe('9.5');
    expect((await balances(token))[vialId]).toBe(6);

    // Reverter devolve o frasquinho ao estoque.
    await reverse(token, done.body.operation.id, 4).expect(201);
    expect((await balances(token))[vialId]).toBe(10);

    // O próprio perfume não serve de embalagem.
    const self = await fraction(token, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 1,
      lossMl: 0,
      packagingVariantIds: [frascoId],
    }).expect(400);
    expect(self.body.error.code).toBe('INVALID_PACKAGING');
  });

  it('permissões e isolamento entre empresas', async () => {
    const a = await registerCompany(app);
    const b = await registerCompany(app);
    const { product, frascoId, decantId } = await perfume(a.accessToken);
    const bottle = await openBottle(a.accessToken, frascoId).expect(201);
    const done = await fraction(a.accessToken, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 2,
      lossMl: 0,
    }).expect(201);

    // B não vê nem mexe no frasco, na operação ou nas variações de A.
    const list = await http()
      .get(`/api/v1/inventory/fractioning/products/${product.id}`)
      .set(auth(b.accessToken))
      .expect(200);
    expect(list.body).toEqual([]);
    await openBottle(b.accessToken, frascoId).expect(404);
    await fraction(b.accessToken, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 1,
      lossMl: 0,
    }).expect(404);
    await reverse(b.accessToken, done.body.operation.id, 1).expect(404);

    // Vendedor não fraciona (adjust_stock).
    const seller = await switchRole(app, a, 'sales');
    await fraction(seller, bottle.body.id, {
      decantVariantId: decantId,
      quantity: 1,
      lossMl: 0,
    }).expect(403);
  });
});
