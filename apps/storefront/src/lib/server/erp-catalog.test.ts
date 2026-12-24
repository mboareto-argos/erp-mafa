import { describe, expect, it, vi } from 'vitest';
import { fetchCatalog, fetchDelivery, fetchProduct } from './erp-api';
import { presentImage } from './images';
import { createReadThrough, entry } from './read-through';

const credential = `mfs_ABCDEFabcdef_${'s'.repeat(43)}`;
const config = { baseUrl: 'https://erp.test/api/v1', credential };
const reply = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(async () => Response.json(body, { status }));

describe('cliente do ERP', () => {
  it('manda credencial e X-Request-Id novo a cada chamada', async () => {
    const fetchImpl = reply({ items: [] });
    await fetchCatalog(config, { fetchImpl });
    await fetchCatalog(config, { fetchImpl });
    const ids = fetchImpl.mock.calls.map(([url, init]) => {
      expect(url).toBe('https://erp.test/api/v1/storefront/catalog/products');
      const headers = new Headers(init?.headers);
      expect(headers.get('authorization')).toBe(`Bearer ${credential}`);
      return headers.get('x-request-id');
    });
    expect(ids[0]).toMatch(/^[0-9a-f-]{36}$/);
    expect(ids[0]).not.toBe(ids[1]);
  });

  it('recusa resposta fora do contrato', async () => {
    await expect(
      fetchCatalog(config, { fetchImpl: reply({ items: [{ custo: 10 }] }) }),
    ).rejects.toMatchObject({ code: 'FORA_DO_CONTRATO' });
  });

  it('o erro leva status, código e id, nunca o CEP ou a credencial', async () => {
    const error = await fetchDelivery(config, '09000000', {
      fetchImpl: reply(
        { error: { code: 'RATE_LIMITED', message: 'Calma.' } },
        429,
      ),
    }).catch((reason: unknown) => reason as Error);
    expect(error).toMatchObject({ status: 429, code: 'RATE_LIMITED' });
    expect(String(error)).not.toMatch(/09000000|mfs_|erp\.test/);
  });

  it('sem conexão vira um erro conhecido, e o slug é escapado', async () => {
    const fetchImpl = vi.fn<typeof fetch>(async () => {
      throw new TypeError('fetch failed');
    });
    await expect(
      fetchProduct(config, '../ping', { fetchImpl }),
    ).rejects.toMatchObject({ status: null, code: 'SEM_CONEXAO' });
    expect(fetchImpl.mock.calls[0][0]).toBe(
      'https://erp.test/api/v1/storefront/catalog/products/..%2Fping',
    );
  });
});

describe('cache do catálogo', () => {
  const start = Date.parse('2026-12-24T12:00:00.000Z');
  const minute = 60_000;

  it('usa o valor guardado por 10 minutos e depois busca na hora', async () => {
    const read = createReadThrough(vi.fn());
    const known = async () => entry('antigo', start);
    const fresh = vi.fn(async () => entry('novo', start + 11 * minute));
    expect(await read(known, fresh, () => start + 9 * minute)).toBe('antigo');
    expect(fresh).not.toHaveBeenCalled();
    expect(await read(known, fresh, () => start + 11 * minute)).toBe('novo');
  });

  it('vence antes quando uma promoção termina', () => {
    const end = new Date(start + 2 * minute).toISOString();
    expect(entry('x', start, [null, end]).staleAt).toBe(start + 2 * minute);
    expect(entry('x', start + 3 * minute, [end]).staleAt).toBe(
      start + 13 * minute,
    );
  });

  it('com o ERP fora, mostra o último valor e espera 30 s para tentar', async () => {
    const log = vi.fn();
    const read = createReadThrough(log);
    const known = async () => entry('antigo', start);
    const fresh = vi.fn(async () => {
      throw new Error('fora do ar');
    });
    const late = start + 20 * minute;
    expect(await read(known, fresh, () => late)).toBe('antigo');
    expect(await read(known, fresh, () => late + 10_000)).toBe('antigo');
    expect(fresh).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledTimes(1);
    await read(known, fresh, () => late + 31_000);
    expect(fresh).toHaveBeenCalledTimes(2);
  });
});

describe('fotos', () => {
  const image = (url: string) => ({ url, role: 'frasco' as const, alt: null });

  it('passa as do Blob, completa as locais e recusa o resto', () => {
    const blob = image('https://x.public.blob.vercel-storage.com/a.webp');
    expect(presentImage(blob, '')).toEqual(blob);
    expect(
      presentImage(image('/uploads/a.webp'), 'http://localhost:3000/')?.url,
    ).toBe('http://localhost:3000/uploads/a.webp');
    expect(presentImage(image('/uploads/a.webp'), '')).toBeNull();
    expect(presentImage(image('javascript:alert(1)'), 'http://x')).toBeNull();
    expect(presentImage(null)).toBeNull();
  });
});
