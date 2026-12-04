import { ExecutionContext, HttpStatus, Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';
import type { Request } from 'express';
import { AppError } from '../../common/errors/app-error';
import { looksLikeChannelCredential } from '../integrations/credential';

// Guard padrao de qualquer endpoint autenticado. Resolve company_id/roleName/
// permissions em request.user via JwtStrategy — TA-SEC-001/TA-TENANT-002.
//
// Credencial de canal (mfs_...) nunca abre rota da equipe (ADR-0008, decisão
// 3): é recusada aqui, antes do passport, com um código próprio.
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  canActivate(context: ExecutionContext) {
    const header =
      context.switchToHttp().getRequest<Request>().header('authorization') ??
      '';
    const [, token] = header.split(' ');
    if (token && looksLikeChannelCredential(token))
      throw new AppError(
        'CHANNEL_CREDENTIAL_NOT_ALLOWED',
        'Credencial de canal não abre rotas da equipe.',
        HttpStatus.UNAUTHORIZED,
      );
    return super.canActivate(context);
  }
}
