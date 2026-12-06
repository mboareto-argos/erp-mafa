import {
  CanActivate,
  ExecutionContext,
  Injectable,
  SetMetadata,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { Request } from 'express';
import { RateLimitRule, RateLimitService } from './rate-limit.service';

export type RateLimitPolicy = 'login' | 'refresh';
const RATE_LIMIT_POLICY = 'rateLimitPolicy';

export const RateLimit = (policy: RateLimitPolicy) =>
  SetMetadata(RATE_LIMIT_POLICY, policy);

export const envLimit = (name: string, fallback: number) => {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value > 0 ? value : fallback;
};

// O web do ERP chama a API de servidor para servidor, então todas as pessoas
// chegam com o IP da função do web. Por isso o limite de 10/min (D4) é por
// conta (e-mail), e o limite por IP é mais folgado. Valores por variável de
// ambiente para ajuste sem deploy de código.
function rulesFor(policy: RateLimitPolicy, req: Request): RateLimitRule[] {
  const ip = req.ip ?? 'desconhecido';
  if (policy === 'login') {
    const body = req.body as { email?: unknown } | undefined;
    const email =
      typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
    return [
      ...(email
        ? [
            {
              name: 'login:account',
              value: email,
              limit: envLimit('RATE_LIMIT_LOGIN_PER_ACCOUNT', 10),
            },
          ]
        : []),
      {
        name: 'login:ip',
        value: ip,
        limit: envLimit('RATE_LIMIT_LOGIN_PER_IP', 100),
      },
    ];
  }
  return [
    {
      name: 'refresh:ip',
      value: ip,
      limit: envLimit('RATE_LIMIT_REFRESH_PER_IP', 300),
    },
  ];
}

@Injectable()
export class RateLimitGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rateLimit: RateLimitService,
  ) {}

  async canActivate(context: ExecutionContext) {
    const policy = this.reflector.get<RateLimitPolicy | undefined>(
      RATE_LIMIT_POLICY,
      context.getHandler(),
    );
    if (!policy) return true;
    const req = context.switchToHttp().getRequest<Request>();
    await this.rateLimit.consume(rulesFor(policy, req));
    return true;
  }
}
