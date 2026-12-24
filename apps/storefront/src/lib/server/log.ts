import 'server-only';
import { describeFailure } from './diagnostics';

/** Uma linha JSON por falha, sem URL, credencial nem dado pessoal. */
export function logFailure(evento: string, error: unknown) {
  console.error(JSON.stringify({ evento, motivo: describeFailure(error) }));
}
