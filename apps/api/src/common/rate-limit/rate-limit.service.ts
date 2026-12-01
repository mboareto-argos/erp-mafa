import { HttpStatus, Injectable } from '@nestjs/common';
import { createHash } from 'node:crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { AppError } from '../errors/app-error';

export const RATE_LIMIT_WINDOW_SECONDS = 60;

export interface RateLimitRule {
  name: string;
  value: string;
  limit: number;
}

export const hashKey = (value: string) =>
  createHash('sha256').update(value).digest('hex').slice(0, 32);

// Limite por janela fixa de 60 s, contado no Postgres (decisão D4): o
// INSERT ... ON CONFLICT é atômico, então duas instâncias da função somam
// no mesmo contador. Chaves guardadas só com hash.
@Injectable()
export class RateLimitService {
  constructor(private readonly prisma: PrismaService) {}

  async consume(rules: RateLimitRule[]) {
    const windowStart = new Date(
      Math.floor(Date.now() / (RATE_LIMIT_WINDOW_SECONDS * 1000)) *
        RATE_LIMIT_WINDOW_SECONDS *
        1000,
    );

    for (const rule of rules) {
      const key = `${rule.name}:${hashKey(rule.value)}`;
      const [row] = await this.prisma.$queryRaw<{ count: number }[]>`
        INSERT INTO rate_limit_buckets (key, window_start, count)
        VALUES (${key}, ${windowStart}, 1)
        ON CONFLICT (key, window_start)
        DO UPDATE SET count = rate_limit_buckets.count + 1
        RETURNING count`;
      if (row.count > rule.limit) {
        const retryAfter = Math.max(
          1,
          Math.ceil(
            (windowStart.getTime() +
              RATE_LIMIT_WINDOW_SECONDS * 1000 -
              Date.now()) /
              1000,
          ),
        );
        throw new AppError(
          'RATE_LIMITED',
          'Muitas tentativas em pouco tempo. Aguarde um minuto e tente novamente.',
          HttpStatus.TOO_MANY_REQUESTS,
          undefined,
          { retryAfterSeconds: retryAfter },
        );
      }
    }

    // Limpeza ocasional das janelas antigas, sem custo em toda requisição.
    if (Math.random() < 0.01) {
      await this.prisma.$executeRaw`
        DELETE FROM rate_limit_buckets
        WHERE window_start < now() - interval '1 hour'`;
    }
  }
}
