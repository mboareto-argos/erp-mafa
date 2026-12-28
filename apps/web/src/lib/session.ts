import 'server-only';

import { cookies, headers } from 'next/headers';
import { fallbackErrorMessage, UNAVAILABLE_MESSAGE } from './api-error';

export const ACCESS_TOKEN_COOKIE = 'erp_mafa_access';
export const REFRESH_TOKEN_COOKIE = 'erp_mafa_refresh';
export const PREAUTH_TOKEN_COOKIE = 'erp_mafa_preauth';

const apiBaseUrl = process.env.API_BASE_URL ?? 'http://localhost:3001/api/v1';

export type SessionTokens = { accessToken: string; refreshToken: string };

export type ApiErrorPayload = {
  error?: { code?: string; message?: string; field?: string };
  message?: string;
};

export class ApiRequestError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

// Cabeçalhos de toda chamada à API (ADR-0016):
// - X-Request-Id: o id da requisição recebida (o Vercel manda x-vercel-id),
//   para ligar o log do web ao da API. Sem ele, a API gera um.
// - x-vercel-protection-bypass: só quando a API de prévia (homologação) tem
//   Deployment Protection; é o segredo "Protection Bypass for Automation" do
//   projeto da API, nunca enviado ao navegador.
export async function apiForwardHeaders(): Promise<Record<string, string>> {
  const forwarded: Record<string, string> = {};
  try {
    const incoming = await headers();
    const requestId =
      incoming.get('x-request-id') ?? incoming.get('x-vercel-id');
    if (requestId) forwarded['X-Request-Id'] = requestId;
  } catch {
    // Fora de uma requisição (build): segue sem id.
  }
  const bypass = process.env.API_PROTECTION_BYPASS_SECRET;
  if (bypass) forwarded['x-vercel-protection-bypass'] = bypass;
  return forwarded;
}

export async function backendRequest(path: string, init?: RequestInit) {
  const response = await fetch(`${apiBaseUrl}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(await apiForwardHeaders()),
      ...init?.headers,
    },
    cache: 'no-store',
  }).catch(() => {
    // Sem resposta da API (rede ou serviço parado).
    throw new ApiRequestError(503, UNAVAILABLE_MESSAGE);
  });

  if (!response.ok) {
    const payload = (await response
      .json()
      .catch(() => ({}))) as ApiErrorPayload;
    throw new ApiRequestError(
      response.status,
      payload.error?.message ??
        payload.message ??
        fallbackErrorMessage(response.status),
    );
  }

  if (response.status === 204) return null;
  return response.json() as Promise<unknown>;
}

export function sessionCookieOptions(maxAge: number) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge,
  };
}

export async function readAccessToken() {
  return (await cookies()).get(ACCESS_TOKEN_COOKIE)?.value;
}

export async function getSession() {
  const accessToken = await readAccessToken();
  if (!accessToken) return null;

  try {
    return await backendRequest('/auth/me', {
      headers: { Authorization: `Bearer ${accessToken}` },
    });
  } catch (error) {
    if (error instanceof ApiRequestError && error.status === 401) return null;
    throw error;
  }
}

export async function backendAuthenticatedRequest(
  path: string,
  init?: RequestInit,
) {
  const accessToken = await readAccessToken();
  if (!accessToken)
    throw new ApiRequestError(401, 'Sessão expirada. Faça login novamente.');
  return backendRequest(path, {
    ...init,
    headers: { ...init?.headers, Authorization: `Bearer ${accessToken}` },
  });
}
