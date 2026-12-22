import { Injectable, NestMiddleware } from '@nestjs/common';
import type { NextFunction, Request, Response } from 'express';
import { randomUUID } from 'node:crypto';
import { requestContext } from './request-context';
import { writeLog } from './log';

// Aceita o id recebido (o web do ERP repassa o seu; o Vercel usa
// "gru1::iad1::...") só se for curto e sem caracteres estranhos. Senão, gera um.
const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{8,128}$/;

interface RequestWithPrincipal extends Request {
  user?: { companyId?: string; integrationClientId?: string };
}

const requestLogEnabled = () =>
  (process.env.LOG_REQUESTS ??
    (process.env.NODE_ENV === 'test' ? 'false' : 'true')) === 'true';

// Id de correlação, cabeçalhos de segurança e uma linha de log por
// requisição (ADR-0016; Fase 1, PR-C). Sem helmet: a lista é curta e fixa.
@Injectable()
export class RequestContextMiddleware implements NestMiddleware {
  use(req: RequestWithPrincipal, res: Response, next: NextFunction) {
    const incoming = req.header('x-request-id');
    const requestId =
      incoming && REQUEST_ID_PATTERN.test(incoming) ? incoming : randomUUID();

    res.setHeader('X-Request-Id', requestId);
    res.removeHeader('X-Powered-By');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Referrer-Policy', 'no-referrer');
    res.setHeader(
      'Strict-Transport-Security',
      'max-age=63072000; includeSubDomains',
    );
    res.setHeader(
      'Content-Security-Policy',
      "default-src 'none'; frame-ancestors 'none'",
    );

    const startedAt = process.hrtime.bigint();
    if (requestLogEnabled()) {
      res.on('finish', () => {
        requestContext.run({ requestId }, () =>
          writeLog('info', 'request', {
            method: req.method,
            // Rota com parâmetros (":id"), nunca a URL com query, que pode
            // ter termos de busca com dados pessoais.
            route: req.route
              ? `${req.baseUrl}${(req.route as { path: string }).path}`
              : // O endereço do aviso de pagamento leva um token (D25).
                req.path.replace(/(\/payment-notifications\/).*/, '$1[oculto]'),
            status: res.statusCode,
            durationMs:
              Number((process.hrtime.bigint() - startedAt) / 1000n) / 1000,
            ...(req.user?.companyId ? { companyId: req.user.companyId } : {}),
            ...(req.user?.integrationClientId
              ? { integrationClientId: req.user.integrationClientId }
              : {}),
          }),
        );
      });
    }

    requestContext.run({ requestId }, () => next());
  }
}
