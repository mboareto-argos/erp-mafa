import { describe, expect, it, vi } from 'vitest';
import { describeFailure, runDiagnostics } from './diagnostics';
import { erpApiConfigFromEnv } from './erp-api';

const credential = `mfs_ABCDEFabcdef_${'s'.repeat(43)}`;
const config = {
  baseUrl: 'https://erp-api.example/api/v1',
  credential,
  bypassSecret: 'bypass-de-teste',
};
const pingBody = {
  ok: true,
  company: { name: 'MAFA Store' },
  channel: 'site',
  serverTime: '2026-12-04T12:00:00.000Z',
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });

describe('runDiagnostics', () => {
  it('chama o ping com a credencial e o bypass, e devolve só estados', async () => {
    const fetchImpl = vi.fn(async () => json(pingBody));
    const result = await runDiagnostics({
      erpConfig: config,
      checkDatabase: async () => undefined,
      fetchImpl: fetchImpl as unknown as typeof fetch,
    });

    expect(result).toMatchObject({ erp: 'ok', banco: 'ok' });
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://erp-api.example/api/v1/storefront/ping');
    expect(init.headers).toMatchObject({
      Authorization: `Bearer ${credential}`,
      'x-vercel-protection-bypass': 'bypass-de-teste',
    });
    expect(JSON.stringify(result)).not.toContain(credential);
    expect(JSON.stringify(result)).not.toContain('MAFA Store');
  });

  it('acusa erro quando a API recusa a credencial', async () => {
    const result = await runDiagnostics({
      erpConfig: config,
      checkDatabase: async () => undefined,
      fetchImpl: (async () =>
        json(
          { error: { code: 'CHANNEL_CREDENTIAL_REVOKED', message: 'x' } },
          401,
        )) as unknown as typeof fetch,
    });
    expect(result.erp).toBe('erro');
  });

  it('acusa erro quando a resposta foge do contrato', async () => {
    const result = await runDiagnostics({
      erpConfig: config,
      checkDatabase: null,
      fetchImpl: (async () =>
        json({
          ...pingBody,
          costPrice: 10,
          channel: 'balcao',
        })) as unknown as typeof fetch,
    });
    expect(result).toMatchObject({ erp: 'erro', banco: 'nao_configurado' });
  });

  it('acusa erro do banco sem vazar a mensagem técnica', async () => {
    const result = await runDiagnostics({
      erpConfig: null,
      checkDatabase: async () => {
        throw new Error('password authentication failed for user x');
      },
    });
    expect(result).toMatchObject({ erp: 'nao_configurado', banco: 'erro' });
    expect(JSON.stringify(result)).not.toContain('password');
  });

  it('registra o motivo da falha só no log, sem URL nem credencial', async () => {
    const logFailure = vi.fn();
    const result = await runDiagnostics({
      erpConfig: null,
      checkDatabase: async () => {
        const error = new Error(
          "Can't reach database server at postgresql://u:segredo@db.example/x?sslmode=require",
        );
        throw Object.assign(error, {
          name: 'PrismaClientInitializationError',
          code: 'P1001',
        });
      },
      logFailure,
    });
    expect(result.banco).toBe('erro');
    expect(logFailure).toHaveBeenCalledWith(
      'banco',
      "PrismaClientInitializationError [P1001]: Can't reach database server at [url]",
    );
  });
});

describe('describeFailure', () => {
  it('oculta URL, credencial e senha', () => {
    const text = describeFailure(
      new Error(
        `falhou com mfs_ABCDEFabcdef_xyz e password=abc em https://h/x`,
      ),
    );
    expect(text).not.toMatch(/mfs_|abc |https:/);
    expect(text).toContain('[credencial]');
    expect(text).toContain('password=[oculto]');
    expect(text).toContain('[url]');
  });
});

describe('erpApiConfigFromEnv', () => {
  it('só configura com URL e credencial', () => {
    expect(erpApiConfigFromEnv({ ERP_API_BASE_URL: 'x' })).toBeNull();
    expect(
      erpApiConfigFromEnv({
        ERP_API_BASE_URL: 'https://erp/api/v1/',
        STOREFRONT_API_CREDENTIAL: credential,
      }),
    ).toEqual({
      baseUrl: 'https://erp/api/v1',
      credential,
      bypassSecret: undefined,
    });
  });
});
