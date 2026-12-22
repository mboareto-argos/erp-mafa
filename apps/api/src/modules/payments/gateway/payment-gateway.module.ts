import { Module } from '@nestjs/common';
import { CashFlowModule } from '../../cash-flow/cash-flow.module';
import { SalesModule } from '../../sales/sales.module';
import { TenancyModule } from '../../tenancy/tenancy.module';
import { ExternalPaymentsService } from './external-payments.service';
import { InfinitePayProvider } from './infinitepay-provider';
import { PaymentGatewayController } from './payment-gateway.controller';
import { PaymentNotificationsController } from './payment-notifications.controller';
import { PaymentNotificationsService } from './payment-notifications.service';
import { FakePaymentProvider } from './fake-payment-provider';
import { PAYMENT_PROVIDERS, type PaymentProvider } from './payment-provider';

// Fase 4 (ADR-0007): pagamento online pelo provedor. O adaptador falso só
// existe fora de produção.
const fakeAllowed = process.env.NODE_ENV !== 'production';

@Module({
  imports: [TenancyModule, SalesModule, CashFlowModule],
  controllers: [PaymentNotificationsController, PaymentGatewayController],
  providers: [
    InfinitePayProvider,
    ...(fakeAllowed ? [FakePaymentProvider] : []),
    {
      provide: PAYMENT_PROVIDERS,
      useFactory: (...providers: PaymentProvider[]) => providers,
      inject: fakeAllowed
        ? [InfinitePayProvider, FakePaymentProvider]
        : [InfinitePayProvider],
    },
    ExternalPaymentsService,
    PaymentNotificationsService,
  ],
  exports: [ExternalPaymentsService],
})
export class PaymentGatewayModule {}
