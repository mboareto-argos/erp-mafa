import {
  CanActivate,
  ExecutionContext,
  HttpStatus,
  Injectable,
} from '@nestjs/common';
import type { Request } from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { AppError } from '../../common/errors/app-error';

const digest = (value: string) => createHash('sha256').update(value).digest();

// D22: o Vercel Cron chama com `Authorization: Bearer <CRON_SECRET>`. Sem a
// variável, a rota fica fechada para todos.
@Injectable()
export class CronSecretGuard implements CanActivate {
  canActivate(context: ExecutionContext) {
    const secret = process.env.CRON_SECRET;
    if (!secret)
      throw new AppError(
        'JOB_NOT_CONFIGURED',
        'Job agendado sem CRON_SECRET configurado.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    const header = context
      .switchToHttp()
      .getRequest<Request>()
      .header('authorization');
    const presented = header?.startsWith('Bearer ') ? header.slice(7) : '';
    // Compara resumos de tamanho fixo: o tempo não revela o segredo.
    if (!presented || !timingSafeEqual(digest(presented), digest(secret)))
      throw new AppError(
        'UNAUTHORIZED',
        'Chamada do job não autorizada.',
        HttpStatus.UNAUTHORIZED,
      );
    return true;
  }
}
