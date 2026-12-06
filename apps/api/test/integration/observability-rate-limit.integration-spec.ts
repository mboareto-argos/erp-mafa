/* eslint-disable @typescript-eslint/no-unsafe-member-access, @typescript-eslint/no-unsafe-argument -- respostas HTTP de supertest/Nest não são tipadas neste nível de teste de integração */
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { createTestApp } from './utils/test-app';
import { registerCompany } from './utils/auth-helpers';
import { PrismaService } from '../../src/prisma/prisma.service';

// Fase 1 da integração com o e-commerce, PR-C (ADR-0016): id de correlação,
// cabeçalhos de segurança, log sem segredo e limite de requisições entre
// instâncias.
describe('Observabilidade e limite de requisições (integração)', () => {
  let appA: INestApplication;
  let appB: INestApplication;
  let prisma: PrismaService;
  const savedEnv = { ...process.env };

  beforeAll(async () => {
    process.env.RATE_LIMIT_LOGIN_PER_ACCOUNT = '3';
    process.env.RATE_LIMIT_LOGIN_PER_IP = '100000';
    process.env.RATE_LIMIT_REFRESH_PER_IP = '100000';
    // Duas instâncias da API, como duas funções do Vercel, no mesmo banco.
    appA = await createTestApp();
    appB = await createTestApp();
    prisma = appA.get(PrismaService);
    await prisma.$executeRaw`DELETE FROM rate_limit_buckets`;
  });

  afterAll(async () => {
    process.env = savedEnv;
    await prisma.$executeRaw`DELETE FROM rate_limit_buckets`;
    await appA.close();
    await appB.close();
  });

  describe('id de correlação e cabeçalhos', () => {
    it('gera um id quando a requisição não traz um', async () => {
      const res = await request(appA.getHttpServer()).get('/api/v1/auth/me');
      expect(res.status).toBe(401);
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('devolve o id recebido, como o repassado pelo web do ERP', async () => {
      const id = 'gru1::iad1::abc123-def';
      const res = await request(appA.getHttpServer())
        .get('/api/v1/auth/me')
        .set('X-Request-Id', id);
      expect(res.headers['x-request-id']).toBe(id);
    });

    it('troca um id malformado por um novo', async () => {
      const res = await request(appA.getHttpServer())
        .get('/api/v1/auth/me')
        .set('X-Request-Id', '<script>');
      expect(res.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    });

    it('responde com os cabeçalhos de segurança e sem X-Powered-By', async () => {
      const res = await request(appA.getHttpServer()).get('/api/v1/auth/me');
      expect(res.headers['x-content-type-options']).toBe('nosniff');
      expect(res.headers['x-frame-options']).toBe('DENY');
      expect(res.headers['referrer-policy']).toBe('no-referrer');
      expect(res.headers['strict-transport-security']).toContain('max-age=');
      expect(res.headers['content-security-policy']).toContain(
        "default-src 'none'",
      );
      expect(res.headers['x-powered-by']).toBeUndefined();
    });
  });

  describe('log por requisição', () => {
    it('registra método, rota, status, id e empresa, sem senha nem token', async () => {
      const session = await registerCompany(appA);
      process.env.LOG_REQUESTS = 'true';
      const written: string[] = [];
      const spy = jest
        .spyOn(process.stdout, 'write')
        .mockImplementation((chunk: string | Uint8Array) => {
          written.push(String(chunk));
          return true;
        });
      try {
        await request(appA.getHttpServer())
          .post('/api/v1/auth/login')
          .send(session.credentials)
          .expect(200);
        await request(appA.getHttpServer())
          .get('/api/v1/auth/me')
          .set('Authorization', `Bearer ${session.accessToken}`)
          .set('X-Request-Id', 'teste-correlacao-0001')
          .expect(200);
        await new Promise((resolve) => setImmediate(resolve));
      } finally {
        spy.mockRestore();
        delete process.env.LOG_REQUESTS;
      }

      const output = written.join('');
      expect(output).not.toContain(session.credentials.password);
      expect(output).not.toContain(session.credentials.email);
      expect(output).not.toContain(session.accessToken);

      const lines = written
        .flatMap((chunk) => chunk.split('\n'))
        .filter(Boolean)
        .map((line) => JSON.parse(line) as Record<string, unknown>);
      const me = lines.find(
        (line) => line.requestId === 'teste-correlacao-0001',
      );
      expect(me).toMatchObject({
        level: 'info',
        message: 'request',
        method: 'GET',
        route: '/api/v1/auth/me',
        status: 200,
        companyId: session.company.id,
      });
      expect(typeof me?.durationMs).toBe('number');
    });
  });

  describe('limite de requisições', () => {
    it('devolve 429 depois do limite por conta, somando as duas instâncias', async () => {
      const session = await registerCompany(appA);
      const attempt = (app: INestApplication) =>
        request(app.getHttpServer())
          .post('/api/v1/auth/login')
          .send({ email: session.credentials.email, password: 'senha-errada' });

      const statuses: number[] = [];
      for (const app of [appA, appB, appA]) {
        statuses.push((await attempt(app)).status);
      }
      expect(statuses).toEqual([401, 401, 401]);

      const blocked = await attempt(appB);
      expect(blocked.status).toBe(429);
      expect(blocked.body.error.code).toBe('RATE_LIMITED');
      expect(Number(blocked.headers['retry-after'])).toBeGreaterThan(0);

      // Nem a senha certa passa enquanto a janela não vira.
      const correct = await request(appA.getHttpServer())
        .post('/api/v1/auth/login')
        .send(session.credentials);
      expect(correct.status).toBe(429);

      // A chave fica só com hash: o e-mail não aparece na tabela.
      const keys = await prisma.$queryRaw<{ key: string }[]>`
        SELECT key FROM rate_limit_buckets`;
      expect(keys.length).toBeGreaterThan(0);
      expect(
        keys.some((row) => row.key.includes(session.credentials.email)),
      ).toBe(false);
    });

    it('o limite de uma conta não afeta outra', async () => {
      const other = await registerCompany(appA);
      await request(appB.getHttpServer())
        .post('/api/v1/auth/login')
        .send(other.credentials)
        .expect(200);
    });

    it('muitas tentativas simultâneas não passam do limite', async () => {
      const session = await registerCompany(appA);
      const results = await Promise.all(
        Array.from({ length: 8 }, (_, index) =>
          request((index % 2 ? appA : appB).getHttpServer())
            .post('/api/v1/auth/login')
            .send({
              email: session.credentials.email,
              password: 'senha-errada',
            }),
        ),
      );
      const statuses = results.map((r) => r.status);
      expect(statuses.filter((s) => s === 401)).toHaveLength(3);
      expect(statuses.filter((s) => s === 429)).toHaveLength(5);
    });

    it('o refresh também é limitado, com 429 no formato padrão', async () => {
      process.env.RATE_LIMIT_REFRESH_PER_IP = '2';
      await prisma.$executeRaw`DELETE FROM rate_limit_buckets WHERE key LIKE 'refresh:%'`;
      try {
        const statuses: number[] = [];
        for (const app of [appA, appB, appA]) {
          const res = await request(app.getHttpServer())
            .post('/api/v1/auth/refresh')
            .send({ refreshToken: 'token-invalido' });
          statuses.push(res.status);
          if (res.status === 429)
            expect(res.body.error.code).toBe('RATE_LIMITED');
        }
        expect(statuses).toEqual([401, 401, 429]);
      } finally {
        process.env.RATE_LIMIT_REFRESH_PER_IP = '100000';
      }
    });
  });
});
