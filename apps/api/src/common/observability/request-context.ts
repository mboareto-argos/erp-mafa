import { AsyncLocalStorage } from 'node:async_hooks';

// Contexto de cada requisição HTTP (ADR-0016): hoje só o id de correlação,
// lido por logs e pelo filtro de erros sem precisar passar o request adiante.
export interface RequestContext {
  requestId: string;
}

export const requestContext = new AsyncLocalStorage<RequestContext>();

export const currentRequestId = (): string | undefined =>
  requestContext.getStore()?.requestId;
