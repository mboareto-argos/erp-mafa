import { createHash, timingSafeEqual } from 'node:crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import type { PaymentNotificationStatus } from '@prisma/client';
import { AppError } from '../../../common/errors/app-error';
import { PrismaService } from '../../../prisma/prisma.service';
import { ExternalPaymentsService } from './external-payments.service';
import { PAYMENT_PROVIDERS, type PaymentProvider } from './payment-provider';

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const digest = (value: string) => createHash('sha256').update(value).digest();

// Avisos do provedor (Fase 4, PR-C; ADR-0024, itens 3, 7 e 8). O aviso só diz
// qual cobrança consultar. Resposta fora de 2xx faz o provedor reenviar, então
// só o que vale tentar de novo responde com erro.
@Injectable()
export class PaymentNotificationsService {
  private readonly logger = new Logger(PaymentNotificationsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly payments: ExternalPaymentsService,
    @Inject(PAYMENT_PROVIDERS) private readonly providers: PaymentProvider[],
  ) {}

  async receive(
    providerId: string,
    companyId: string,
    token: string,
    body: unknown,
  ) {
    const provider = this.providers.find((p) => p.id === providerId);
    // A empresa vem do endereço, mas só vale com o token dela (TA-TENANT-002).
    const account =
      provider && UUID.test(companyId)
        ? await this.prisma.withTenant(companyId, () =>
            this.prisma.paymentProviderAccount.findUnique({
              where: {
                companyId_provider: { companyId, provider: provider.id },
              },
              select: { webhookToken: true },
            }),
          )
        : null;
    if (
      !provider ||
      !account?.webhookToken ||
      !timingSafeEqual(digest(token), digest(account.webhookToken))
    )
      throw new AppError(
        'UNAUTHORIZED',
        'Aviso não autorizado.',
        HttpStatus.UNAUTHORIZED,
      );

    const bodyHash = digest(JSON.stringify(body) ?? '').toString('hex');
    const key = {
      companyId_provider_bodyHash: {
        companyId,
        provider: provider.id,
        bodyHash,
      },
    };
    const fields = Object.keys(
      typeof body === 'object' && body !== null ? body : {},
    )
      .slice(0, 30)
      .map((name) => name.slice(0, 40));

    const ref = provider.parseNotification(body, {});
    if (!ref) {
      // Fica gravado, só com os nomes dos campos: sem isso, um aviso em
      // formato novo some sem deixar rastro (PR-E).
      const lastError = 'Formato não reconhecido.';
      await this.prisma.withTenant(companyId, () =>
        this.prisma.paymentNotification.upsert({
          where: key,
          create: {
            companyId,
            provider: provider.id,
            bodyHash,
            fields,
            status: 'failed',
            lastError,
          },
          update: { attempts: { increment: 1 }, lastError },
        }),
      );
      this.logger.warn('Aviso de pagamento em formato não reconhecido.');
      throw new AppError(
        'INVALID_NOTIFICATION',
        'Aviso inválido.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const payment = await this.payments.findByExternalId(
      companyId,
      provider.id,
      ref.externalId,
    );
    const entry = await this.prisma.withTenant(companyId, () =>
      this.prisma.paymentNotification.upsert({
        where: key,
        create: {
          companyId,
          provider: provider.id,
          bodyHash,
          externalPaymentId: payment?.id,
          event: ref.event,
          fields,
        },
        update: { attempts: { increment: 1 } },
      }),
    );
    if (entry.status === 'processed' || entry.status === 'ignored') return;

    const finish = (status: PaymentNotificationStatus, lastError?: string) =>
      this.prisma.withTenant(companyId, () =>
        this.prisma.paymentNotification.update({
          where: { id: entry.id },
          data: {
            status,
            lastError: lastError ?? null,
            processedAt: status === 'failed' ? null : new Date(),
          },
        }),
      );

    if (!payment) {
      this.logger.warn('Aviso de pagamento sem cobrança correspondente.');
      await finish('ignored', 'Cobrança não encontrada.');
      return;
    }

    try {
      const alreadyApproved = payment.approvedAt !== null;
      const current = alreadyApproved
        ? payment
        : await this.payments.sync(
            companyId,
            payment.id,
            new Date(),
            ref.providerData,
          );
      if (!current.approvedAt)
        throw new Error('A consulta não confirmou o pagamento.');
      if (ref.event === 'settled' || ref.event === 'refunded')
        await this.payments.applyNotice(companyId, payment.id, ref.event);
      else if (alreadyApproved && !ref.event)
        // Pode ser a liquidação ou o estorno, sem dizer qual: os nomes dos
        // campos ficam gravados para descobrir (PR-E).
        this.logger.warn(
          `Aviso sem tipo para o pagamento ${payment.id}, já confirmado.`,
        );
    } catch (error) {
      const message = (
        error instanceof Error ? error.message : String(error)
      ).slice(0, 300);
      await finish('failed', message);
      this.logger.warn(`Aviso do pagamento ${payment.id} falhou: ${message}`);
      throw new AppError(
        'PAYMENT_NOT_CONFIRMED',
        'Pagamento ainda não confirmado. Reenvie o aviso.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    await finish('processed');
  }
}
