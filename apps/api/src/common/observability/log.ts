import type { LoggerService } from '@nestjs/common';
import { currentRequestId } from './request-context';

// Uma linha JSON por evento, no stdout (o Vercel coleta o stdout da função).
// Nunca registre corpo de requisição, cabeçalho de autorização, token,
// senha ou dado pessoal (ADR-0016).
export function writeLog(
  level: 'info' | 'warn' | 'error',
  message: string,
  fields: Record<string, unknown> = {},
) {
  const requestId = currentRequestId();
  const line = JSON.stringify({
    time: new Date().toISOString(),
    level,
    message,
    ...(requestId ? { requestId } : {}),
    ...fields,
  });
  if (level === 'error') process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

const describe = (value: unknown) =>
  value instanceof Error
    ? { error: value.name, detail: value.message, stack: value.stack }
    : { detail: typeof value === 'string' ? value : JSON.stringify(value) };

// Logger do Nest em JSON, ativo em produção e prévia (ver main.ts).
export class JsonLogger implements LoggerService {
  log(message: unknown, context?: string) {
    writeLog('info', String(message), context ? { context } : {});
  }
  warn(message: unknown, context?: string) {
    writeLog('warn', String(message), context ? { context } : {});
  }
  error(message: unknown, stackOrContext?: string, context?: string) {
    writeLog(
      'error',
      message instanceof Error ? message.message : String(message),
      {
        ...(message instanceof Error ? describe(message) : {}),
        ...((context ?? stackOrContext)
          ? { context: context ?? stackOrContext }
          : {}),
      },
    );
  }
  debug() {}
  verbose() {}
}

export { describe as describeError };
