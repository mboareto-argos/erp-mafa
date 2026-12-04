import { Controller, Get, UseGuards } from '@nestjs/common';
import {
  storefrontPingResponseSchema,
  type StorefrontPingResponse,
} from '@erp-mafa/storefront-contracts';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CurrentChannel,
  type ChannelPrincipal,
} from '../integrations/channel-principal';
import { RequireScope } from '../integrations/channel-route.decorators';
import { IntegrationAuthGuard } from '../integrations/integration-auth.guard';

// Rotas do e-commerce (ADR-0008). Só credencial de canal entra aqui, e cada
// resposta sai por lista fechada de campos, validada pelo contrato.
@Controller('storefront')
@UseGuards(IntegrationAuthGuard)
export class StorefrontController {
  constructor(private readonly prisma: PrismaService) {}

  @Get('ping')
  @RequireScope('catalog:read')
  async ping(
    @CurrentChannel() channel: ChannelPrincipal,
  ): Promise<StorefrontPingResponse> {
    const company = await this.prisma.company.findUniqueOrThrow({
      where: { id: channel.companyId },
      select: { name: true },
    });
    return storefrontPingResponseSchema.parse({
      ok: true,
      company: { name: company.name },
      channel: channel.channel,
      serverTime: new Date().toISOString(),
    });
  }
}
