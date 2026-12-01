/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-argument -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { createProduct } from './utils/catalog-helpers';
import {
  createCustomer,
  createPaymentMethod,
  receiveStock,
} from './utils/sales-helpers';
import { PrismaService } from '../../src/prisma/prisma.service';

// Fase 1 da integração com o e-commerce (N1 e N2): trava de estoque sob
// concorrência e data de confirmação da venda nos relatórios.
describe('Estoque sob concorrência e data de confirmação (integração)', () => {
  let app: INestApplication;
  let prisma: PrismaService;
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    app = await createTestApp();
    prisma = app.get(PrismaService);
  });

  afterAll(async () => {
    await app.close();
  });

  async function setup(stockQuantity: number) {
    const session = await registerCompany(app);
    const product = await createProduct(app, session.accessToken);
    const variantId = product.variants[0].id as string;
    await receiveStock(app, session.accessToken, variantId, stockQuantity, 40);
    const customer = await createCustomer(app, session.accessToken);
    const paymentMethod = await createPaymentMethod(app, session.accessToken);
    return { session, variantId, customer, paymentMethod };
  }

  async function draft(
    token: string,
    variantId: string,
    customerId?: string,
    quantity = 1,
  ) {
    const res = await request(app.getHttpServer())
      .post('/api/v1/sales')
      .set(auth(token))
      .send({
        customerId,
        channel: 'presencial',
        items: [{ productVariantId: variantId, quantity, unitPrice: 100 }],
      })
      .expect(201);
    return res.body.id as string;
  }

  function confirm(token: string, saleId: string, paymentMethodId: string) {
    return request(app.getHttpServer())
      .post(`/api/v1/sales/${saleId}/confirm`)
      .set(auth(token))
      .send({ payments: [{ paymentMethodId, amount: 100 }] });
  }

  async function available(companyId: string, variantId: string) {
    const balance = await prisma.withTenant(companyId, () =>
      prisma.stockBalance.findFirstOrThrow({
        where: { companyId, productVariantId: variantId },
      }),
    );
    return Number(balance.quantityAvailable);
  }

  it('duas vendas simultâneas da última unidade: só uma confirma', async () => {
    const { session, variantId, paymentMethod } = await setup(1);
    const saleA = await draft(session.accessToken, variantId);
    const saleB = await draft(session.accessToken, variantId);

    const results = await Promise.all([
      confirm(session.accessToken, saleA, paymentMethod.id),
      confirm(session.accessToken, saleB, paymentMethod.id),
    ]);

    const statuses = results.map((r) => r.status).sort();
    expect(statuses).toEqual([201, 400]);
    const refused = results.find((r) => r.status === 400)!;
    expect(refused.body.error.code).toBe('STOCK_INSUFFICIENT');
    expect(await available(session.company.id, variantId)).toBe(0);
  });

  it('duas reservas simultâneas da última unidade: só uma reserva', async () => {
    const { session, variantId, customer } = await setup(1);
    const saleA = await draft(session.accessToken, variantId, customer.id);
    const saleB = await draft(session.accessToken, variantId, customer.id);

    const results = await Promise.all(
      [saleA, saleB].map((id) =>
        request(app.getHttpServer())
          .post(`/api/v1/sales/${id}/reserve`)
          .set(auth(session.accessToken)),
      ),
    );

    expect(results.map((r) => r.status).sort()).toEqual([201, 400]);
    expect(await available(session.company.id, variantId)).toBe(0);
  });

  it('a mesma venda confirmada duas vezes ao mesmo tempo baixa o estoque uma vez só', async () => {
    const { session, variantId, paymentMethod } = await setup(5);
    const sale = await draft(session.accessToken, variantId);

    const results = await Promise.all([
      confirm(session.accessToken, sale, paymentMethod.id),
      confirm(session.accessToken, sale, paymentMethod.id),
    ]);

    expect(results.map((r) => r.status).sort()).toEqual([201, 409]);
    const conflict = results.find((r) => r.status === 409)!;
    expect(conflict.body.error.code).toBe('INVALID_SALE_STATUS');
    expect(await available(session.company.id, variantId)).toBe(4);
  });

  it('empresa que permite estoque negativo continua podendo vender sem saldo', async () => {
    const { session, variantId, paymentMethod } = await setup(1);
    await prisma.company.update({
      where: { id: session.company.id },
      data: { allowNegativeStock: true },
    });
    const saleA = await draft(session.accessToken, variantId);
    const saleB = await draft(session.accessToken, variantId);

    const results = await Promise.all([
      confirm(session.accessToken, saleA, paymentMethod.id),
      confirm(session.accessToken, saleB, paymentMethod.id),
    ]);

    expect(results.map((r) => r.status)).toEqual([201, 201]);
    expect(await available(session.company.id, variantId)).toBe(-1);
  });

  it('o banco recusa um UPDATE direto que deixaria o saldo negativo', async () => {
    const { session, variantId } = await setup(1);

    await expect(
      prisma.withTenant(
        session.company.id,
        () =>
          prisma.$executeRaw`
            UPDATE stock_balances SET quantity_available = -1
            WHERE company_id = ${session.company.id}::uuid
              AND product_variant_id = ${variantId}::uuid`,
      ),
    ).rejects.toThrow();
    expect(await available(session.company.id, variantId)).toBe(1);
  });

  it('a confirmação grava a data, e o relatório usa a data da confirmação', async () => {
    const { session, variantId, paymentMethod } = await setup(3);
    const sale = await draft(session.accessToken, variantId);

    // Rascunho criado "ontem" e confirmado hoje.
    const yesterday = new Date(Date.now() - 24 * 60 * 60 * 1000);
    await prisma.withTenant(
      session.company.id,
      () =>
        prisma.$executeRaw`
          UPDATE sales SET created_at = ${yesterday}
          WHERE id = ${sale}::uuid`,
    );
    const confirmed = await confirm(
      session.accessToken,
      sale,
      paymentMethod.id,
    );
    expect(confirmed.status).toBe(201);
    expect(confirmed.body.confirmedAt).toBeTruthy();

    const report = (from: Date, to: Date) =>
      request(app.getHttpServer())
        .get('/api/v1/reporting/sales')
        .query({ from: from.toISOString(), to: to.toISOString() })
        .set(auth(session.accessToken))
        .expect(200);

    const startOfYesterday = new Date(yesterday);
    startOfYesterday.setUTCHours(0, 0, 0, 0);
    const endOfYesterday = new Date(yesterday);
    endOfYesterday.setUTCHours(23, 59, 59, 999);
    const now = new Date();

    const onConfirmationDay = await report(
      new Date(now.getTime() - 60 * 60 * 1000),
      new Date(now.getTime() + 60 * 60 * 1000),
    );
    expect(onConfirmationDay.body.totals.salesCount).toBe(1);

    const onCreationDay = await report(startOfYesterday, endOfYesterday);
    expect(onCreationDay.body.totals.salesCount).toBe(0);
  });
});
