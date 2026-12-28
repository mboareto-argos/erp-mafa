import 'server-only';
import { pingErp, type ErpApiConfig } from './erp-api';

export type CheckStatus = 'ok' | 'erro' | 'nao_configurado';

export type DiagnosticsResult = {
  erp: CheckStatus;
  banco: CheckStatus;
  verificadoEm: string;
};

// Diagnóstico da Fase 1: o site alcança a API de canal com a sua credencial
// e o próprio banco? Devolve só estados: nada da credencial, da URL nem do
// erro técnico sai para quem chama.
// O motivo técnico de uma falha vai só para o log do servidor, sem URL de
// conexão, senha nem credencial.
export function describeFailure(error: unknown): string {
  // O Prisma põe os valores da consulta na mensagem: no log vai só o código.
  if (
    error instanceof Error &&
    /^PrismaClient(Validation|KnownRequest|UnknownRequest)Error$/.test(
      error.name,
    )
  )
    return [error.name, 'code' in error && error.code]
      .filter(Boolean)
      .join(' ');
  const raw =
    error instanceof Error
      ? `${error.name}${'code' in error && error.code ? ` [${String(error.code)}]` : ''}: ${error.message}`
      : String(error);
  return raw
    .replace(/[a-z][a-z0-9+.-]*:\/\/[^\s'"`]+/gi, '[url]')
    .replace(/mfs_[A-Za-z0-9_-]+/g, '[credencial]')
    .replace(/[^\s@<>"']+@[^\s@<>"']+/g, '[e-mail]')
    .replace(/password=[^\s&]+/gi, 'password=[oculto]')
    .slice(0, 1000);
}

export async function runDiagnostics(deps: {
  erpConfig: ErpApiConfig | null;
  checkDatabase: (() => Promise<void>) | null;
  fetchImpl?: typeof fetch;
  logFailure?: (check: 'erp' | 'banco', reason: string) => void;
}): Promise<DiagnosticsResult> {
  const fail = (check: 'erp' | 'banco') => (error: unknown) => {
    deps.logFailure?.(check, describeFailure(error));
    return 'erro' as const;
  };
  const [erp, banco] = await Promise.all([
    deps.erpConfig
      ? pingErp(deps.erpConfig, deps.fetchImpl).then(
          () => 'ok' as const,
          fail('erp'),
        )
      : Promise.resolve('nao_configurado' as const),
    deps.checkDatabase
      ? deps.checkDatabase().then(() => 'ok' as const, fail('banco'))
      : Promise.resolve('nao_configurado' as const),
  ]);
  return { erp, banco, verificadoEm: new Date().toISOString() };
}
