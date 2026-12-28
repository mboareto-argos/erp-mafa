import { afterEach, describe, expect, it, vi } from 'vitest';

import { UNAVAILABLE_MESSAGE } from '@/lib/api-error';
import { POST } from './route';

const login = () =>
  POST(
    new Request('http://localhost/api/session/login', {
      method: 'POST',
      body: JSON.stringify({ email: 'a@exemplo.test', password: 'x' }),
    }),
  );

afterEach(() => vi.unstubAllGlobals());

describe('login com a API indisponível', () => {
  it('avisa que o sistema está fora do ar quando a API cai sem JSON', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(
        async () =>
          new Response('A server error has occurred', { status: 500 }),
      ),
    );
    const response = await login();
    expect(response.status).toBe(500);
    expect(await response.json()).toEqual({ message: UNAVAILABLE_MESSAGE });
  });

  it('avisa o mesmo quando a API nem responde', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockRejectedValue(new TypeError('fetch failed')),
    );
    const response = await login();
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ message: UNAVAILABLE_MESSAGE });
  });

  it('mantém a mensagem da API para senha errada', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        Response.json(
          {
            error: {
              code: 'UNAUTHORIZED',
              message: 'E-mail ou senha inválidos.',
            },
          },
          { status: 401 },
        ),
      ),
    );
    const response = await login();
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({
      message: 'E-mail ou senha inválidos.',
    });
  });
});
