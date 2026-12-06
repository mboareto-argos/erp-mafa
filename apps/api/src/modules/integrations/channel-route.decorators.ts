import { SetMetadata } from '@nestjs/common';
import type { StorefrontScope } from '@erp-mafa/storefront-contracts';

export const REQUIRED_SCOPE = 'channelRequiredScope';
export const REQUIRES_IDEMPOTENCY = 'channelRequiresIdempotency';

// Cada rota de canal declara o seu escopo (ADR-0008, decisão 4). Sem ele, o
// IntegrationAuthGuard recusa a rota com 403: o padrão é fechado.
export const RequireScope = (scope: StorefrontScope) =>
  SetMetadata(REQUIRED_SCOPE, scope);

// Rotas de canal com efeito exigem Idempotency-Key (ADR-0008, decisão 6).
export const RequireIdempotency = () => SetMetadata(REQUIRES_IDEMPOTENCY, true);
