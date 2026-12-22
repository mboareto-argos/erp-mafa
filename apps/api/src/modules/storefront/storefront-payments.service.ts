import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import {
  storefrontPaymentChargeSchema,
  storefrontPaymentStatusSchema,
  type StorefrontCheckPaymentRequest,
  type StorefrontPaymentCharge,
  type StorefrontPaymentStatus,
} from '@erp-mafa/storefront-contracts';
import { AppError } from '../../common/errors/app-error';
import type { ChannelPrincipal } from '../integrations/channel-principal';
import { ExternalPaymentsService } from '../payments/gateway/external-payments.service';
import { OnlineOrdersService } from '../sales/orders/online-orders.service';

// Pagamento do pedido pelo canal (Fase 4, PR-D; ADR-0024, item 2). O site
// recebe só a URL, o valor e o vencimento.
@Injectable()
export class StorefrontPaymentsService {
  private readonly logger = new Logger(StorefrontPaymentsService.name);

  constructor(
    private readonly orders: OnlineOrdersService,
    private readonly payments: ExternalPaymentsService,
  ) {}

  async start(
    channel: ChannelPrincipal,
    number: string,
    returnUrl: string,
  ): Promise<StorefrontPaymentCharge> {
    const orderId = await this.orderId(channel, number);
    const charge = await this.payments.startCharge(
      channel.companyId,
      orderId,
      new Date(),
      returnUrl,
    );
    return storefrontPaymentChargeSchema.parse({
      checkoutUrl: charge.checkoutUrl,
      amount: charge.amount,
      expiresAt: charge.expiresAt,
    });
  }

  async check(
    channel: ChannelPrincipal,
    number: string,
    refs: StorefrontCheckPaymentRequest,
  ): Promise<StorefrontPaymentStatus> {
    const orderId = await this.orderId(channel, number);
    const found = (
      await this.payments.listForOrder(channel.companyId, orderId)
    ).find((payment) => payment.externalId === refs.orderNsu);
    if (!found)
      throw new AppError(
        'PAYMENT_NOT_FOUND',
        'Pagamento não encontrado.',
        HttpStatus.NOT_FOUND,
      );
    let payment: { approvedAt: Date | null; divergence: string | null } = found;
    if (!found.approvedAt)
      try {
        payment = await this.payments.sync(
          channel.companyId,
          found.id,
          new Date(),
          { slug: refs.slug, transactionNsu: refs.transactionNsu },
        );
      } catch (error) {
        // Provedor fora do ar: o aviso ainda pode confirmar.
        this.logger.warn(
          `Consulta do pagamento ${found.id} falhou: ${error instanceof Error ? error.message : 'erro'}`,
        );
      }
    const order = await this.orders.getForChannel(
      channel.companyId,
      channel.integrationClientId,
      number,
    );
    return storefrontPaymentStatusSchema.parse({
      payment: !payment.approvedAt
        ? 'pending'
        : payment.divergence
          ? 'under_review'
          : 'confirmed',
      orderStatus: order.status,
    });
  }

  private orderId(channel: ChannelPrincipal, number: string) {
    return this.orders.idForChannel(
      channel.companyId,
      channel.integrationClientId,
      number,
    );
  }
}
