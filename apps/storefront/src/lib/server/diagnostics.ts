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
export async function runDiagnostics(deps: {
  erpConfig: ErpApiConfig | null;
  checkDatabase: (() => Promise<void>) | null;
  fetchImpl?: typeof fetch;
}): Promise<DiagnosticsResult> {
  const [erp, banco] = await Promise.all([
    deps.erpConfig
      ? pingErp(deps.erpConfig, deps.fetchImpl).then(
          () => 'ok' as const,
          () => 'erro' as const,
        )
      : Promise.resolve('nao_configurado' as const),
    deps.checkDatabase
      ? deps.checkDatabase().then(
          () => 'ok' as const,
          () => 'erro' as const,
        )
      : Promise.resolve('nao_configurado' as const),
  ]);
  return { erp, banco, verificadoEm: new Date().toISOString() };
}
