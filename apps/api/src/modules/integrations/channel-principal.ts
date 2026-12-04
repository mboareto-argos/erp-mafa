import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type {
  StorefrontChannel,
  StorefrontScope,
} from '@erp-mafa/storefront-contracts';

// request.user numa rota de canal (ADR-0008, decisão 9). companyId vem só da
// credencial validada, nunca do corpo nem de cabeçalho da requisição; é ele
// que faz o TenantTransactionInterceptor abrir a transação com RLS.
export interface ChannelPrincipal {
  companyId: string;
  channel: StorefrontChannel;
  scopes: StorefrontScope[];
  integrationClientId: string;
}

export const CurrentChannel = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): ChannelPrincipal =>
    ctx.switchToHttp().getRequest<{ user: ChannelPrincipal }>().user,
);
