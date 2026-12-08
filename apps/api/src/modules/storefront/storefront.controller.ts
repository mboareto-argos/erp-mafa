import {
  Controller,
  Get,
  HttpStatus,
  Param,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  storefrontPingResponseSchema,
  type StorefrontCatalogResponse,
  type StorefrontDeliveryCheckResponse,
  type StorefrontPingResponse,
  type StorefrontProductDetail,
} from '@erp-mafa/storefront-contracts';
import { AppError } from '../../common/errors/app-error';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CurrentChannel,
  type ChannelPrincipal,
} from '../integrations/channel-principal';
import { RequireScope } from '../integrations/channel-route.decorators';
import { IntegrationAuthGuard } from '../integrations/integration-auth.guard';
import { DeliveryService } from '../delivery/delivery.service';
import { StorefrontCatalogService } from './storefront-catalog.service';

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

// Rotas do e-commerce (ADR-0008). Só credencial de canal entra aqui, e cada
// resposta sai por lista fechada de campos, validada pelo contrato.
@Controller('storefront')
@UseGuards(IntegrationAuthGuard)
export class StorefrontController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly catalog: StorefrontCatalogService,
    private readonly delivery: DeliveryService,
  ) {}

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

  // Fase 2, PR-F: catálogo publicado no site, sem custo, margem, fornecedor
  // nem saldo (ADR-0008, decisão 5; D10).
  @Get('catalog/products')
  @RequireScope('catalog:read')
  products(
    @CurrentChannel() channel: ChannelPrincipal,
  ): Promise<StorefrontCatalogResponse> {
    return this.catalog.list(channel.companyId);
  }

  @Get('catalog/products/:slug')
  @RequireScope('catalog:read')
  product(
    @CurrentChannel() channel: ChannelPrincipal,
    @Param('slug') slug: string,
  ): Promise<StorefrontProductDetail> {
    if (!SLUG.test(slug) || slug.length > 120)
      throw new AppError(
        'PRODUCT_NOT_FOUND',
        'Produto não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    return this.catalog.detail(channel.companyId, slug);
  }

  // Fase 3, PR-B (ADR-0011): o CEP é atendido? Prazo em dias úteis, sem custo.
  @Get('delivery/check')
  @RequireScope('catalog:read')
  deliveryCheck(
    @CurrentChannel() channel: ChannelPrincipal,
    @Query('cep') cep: string | undefined,
  ): Promise<StorefrontDeliveryCheckResponse> {
    return this.delivery.check(channel.companyId, cep);
  }
}
