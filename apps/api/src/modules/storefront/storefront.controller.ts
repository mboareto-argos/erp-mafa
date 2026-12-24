import {
  Body,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  storefrontCancelOrderRequestSchema,
  storefrontCreateOrderRequestSchema,
  storefrontCheckPaymentRequestSchema,
  storefrontPingResponseSchema,
  storefrontStartPaymentRequestSchema,
  type StorefrontCheckPaymentRequest,
  type StorefrontPaymentCharge,
  type StorefrontPaymentStatus,
  type StorefrontStartPaymentRequest,
  type StorefrontCancelOrderRequest,
  type StorefrontOrder,
  type StorefrontCatalogResponse,
  type StorefrontDeliveryCheckResponse,
  type StorefrontOlfactoryProfilesResponse,
  type StorefrontPingResponse,
  type StorefrontProductDetail,
} from '@erp-mafa/storefront-contracts';
import { AppError } from '../../common/errors/app-error';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { IdempotencyService } from '../idempotency/idempotency.service';
import { OnlineOrdersService } from '../sales/orders/online-orders.service';
import { PrismaService } from '../../prisma/prisma.service';
import {
  CurrentChannel,
  type ChannelPrincipal,
} from '../integrations/channel-principal';
import { RequireScope } from '../integrations/channel-route.decorators';
import { IntegrationAuthGuard } from '../integrations/integration-auth.guard';
import { DeliveryService } from '../delivery/delivery.service';
import { StorefrontPaymentsService } from './storefront-payments.service';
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
    private readonly orders: OnlineOrdersService,
    private readonly idempotency: IdempotencyService,
    private readonly payments: StorefrontPaymentsService,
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

  // Fase 5, PR-B: fichas olfativas aprovadas de todos os produtos publicados.
  @Get('catalog/olfactory-profiles')
  @RequireScope('catalog:read')
  olfactoryProfiles(
    @CurrentChannel() channel: ChannelPrincipal,
  ): Promise<StorefrontOlfactoryProfilesResponse> {
    return this.catalog.olfactoryProfiles(channel.companyId);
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

  // Fase 3, PR-F (ADR-0022, item 10): pedido online. A chave de idempotência
  // é obrigatória: reenviar o mesmo pedido devolve o mesmo resultado.
  @Post('orders')
  @RequireScope('orders:write')
  createOrder(
    @CurrentChannel() channel: ChannelPrincipal,
    @Body(new ZodValidationPipe(storefrontCreateOrderRequestSchema))
    body: Parameters<OnlineOrdersService['create']>[2],
    @Headers('idempotency-key') idempotencyKey: string | undefined,
  ): Promise<StorefrontOrder> {
    if (!idempotencyKey)
      throw new AppError(
        'IDEMPOTENCY_KEY_REQUIRED',
        'Envie o cabeçalho Idempotency-Key.',
        HttpStatus.BAD_REQUEST,
        'Idempotency-Key',
      );
    return this.idempotency.execute(
      channel.companyId,
      `storefront.orders.create:${channel.integrationClientId}`,
      idempotencyKey,
      () => this.orders.create(channel.companyId, channel, body),
    );
  }

  @Get('orders/:number')
  @RequireScope('orders:read')
  order(
    @CurrentChannel() channel: ChannelPrincipal,
    @Param('number') number: string,
  ): Promise<StorefrontOrder> {
    return this.orders.getForChannel(
      channel.companyId,
      channel.integrationClientId,
      number,
    );
  }

  // Fase 4, PR-D (ADR-0024): página de pagamento do pedido. Repetir devolve a
  // mesma cobrança enquanto ela valer.
  @Post('orders/:number/payment')
  @HttpCode(HttpStatus.OK)
  @RequireScope('orders:write')
  startPayment(
    @CurrentChannel() channel: ChannelPrincipal,
    @Param('number') number: string,
    @Body(new ZodValidationPipe(storefrontStartPaymentRequestSchema))
    body: StorefrontStartPaymentRequest,
  ): Promise<StorefrontPaymentCharge> {
    return this.payments.start(channel, number, body.returnUrl);
  }

  // Volta do cliente: os ids da URL só dizem o que consultar (D25).
  @Post('orders/:number/payment/check')
  @HttpCode(HttpStatus.OK)
  @RequireScope('orders:write')
  checkPayment(
    @CurrentChannel() channel: ChannelPrincipal,
    @Param('number') number: string,
    @Body(new ZodValidationPipe(storefrontCheckPaymentRequestSchema))
    body: StorefrontCheckPaymentRequest,
  ): Promise<StorefrontPaymentStatus> {
    return this.payments.check(channel, number, body);
  }

  @Post('orders/:number/cancel')
  @HttpCode(HttpStatus.OK)
  @RequireScope('orders:write')
  cancelOrder(
    @CurrentChannel() channel: ChannelPrincipal,
    @Param('number') number: string,
    @Body(new ZodValidationPipe(storefrontCancelOrderRequestSchema))
    body: StorefrontCancelOrderRequest,
  ): Promise<StorefrontOrder> {
    return this.orders.cancelByChannel(
      channel.companyId,
      channel.integrationClientId,
      number,
      body.reason,
    );
  }
}
