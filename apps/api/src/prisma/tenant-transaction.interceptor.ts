import {
  CallHandler,
  ExecutionContext,
  Injectable,
  NestInterceptor,
} from '@nestjs/common';
import type { Request } from 'express';
import { Observable, from, lastValueFrom } from 'rxjs';
import type { RequestWithTenant } from '../modules/tenancy/jwt-payload.interface';
import { PrismaService } from './prisma.service';

const READ_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

@Injectable()
export class TenantTransactionInterceptor implements NestInterceptor {
  constructor(private readonly prisma: PrismaService) {}

  intercept(context: ExecutionContext, next: CallHandler): Observable<unknown> {
    const request = context
      .switchToHttp()
      .getRequest<Request & RequestWithTenant>();
    const companyId = request.user?.companyId;

    if (!companyId) return next.handle();

    return from(
      this.prisma.withTenant(companyId, () => {
        // Qualquer escrita pode gerar evento, inclusive pelo gatilho de saldo
        // no banco, que a aplicação não vê (ADR-0027).
        if (!READ_METHODS.has(request.method)) this.prisma.signalEvents();
        return lastValueFrom(next.handle());
      }),
    );
  }
}
