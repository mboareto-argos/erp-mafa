import { MiddlewareConsumer, Module, NestModule } from '@nestjs/common';
import { RequestContextMiddleware } from './common/observability/request-context.middleware';
import { RateLimitModule } from './common/rate-limit/rate-limit.module';
import { ConfigModule } from '@nestjs/config';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { PrismaModule } from './prisma/prisma.module';
import { IdentityModule } from './modules/identity/identity.module';
import { TenancyModule } from './modules/tenancy/tenancy.module';
import { CatalogModule } from './modules/catalog/catalog.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { PurchasingModule } from './modules/purchasing/purchasing.module';
import { CustomersModule } from './modules/customers/customers.module';
import { CampaignsModule } from './modules/campaigns/campaigns.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { SalesModule } from './modules/sales/sales.module';
import { CashFlowModule } from './modules/cash-flow/cash-flow.module';
import { FinancialAccountsModule } from './modules/financial-accounts/financial-accounts.module';
import { ReceivablesModule } from './modules/receivables/receivables.module';
import { PayablesModule } from './modules/payables/payables.module';
import { ExpensesModule } from './modules/expenses/expenses.module';
import { ReportingModule } from './modules/reporting/reporting.module';
import { ImportsModule } from './modules/imports/imports.module';
import { AuditModule } from './modules/audit/audit.module';
import { IdempotencyModule } from './modules/idempotency/idempotency.module';
import { IntegrationsModule } from './modules/integrations/integrations.module';
import { StorefrontModule } from './modules/storefront/storefront.module';
import { DeliveryModule } from './modules/delivery/delivery.module';
import { OutboxModule } from './modules/events/outbox.module';
import { EventsModule } from './modules/events/events.module';
import { PaymentGatewayModule } from './modules/payments/gateway/payment-gateway.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    PrismaModule,
    RateLimitModule,
    AuditModule,
    OutboxModule,
    IdempotencyModule,
    IdentityModule,
    TenancyModule,
    CatalogModule,
    InventoryModule,
    PurchasingModule,
    CustomersModule,
    CampaignsModule,
    PaymentsModule,
    SalesModule,
    CashFlowModule,
    FinancialAccountsModule,
    ReceivablesModule,
    PayablesModule,
    ExpensesModule,
    ReportingModule,
    ImportsModule,
    IntegrationsModule,
    DeliveryModule,
    StorefrontModule,
    EventsModule,
    PaymentGatewayModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule implements NestModule {
  configure(consumer: MiddlewareConsumer) {
    consumer.apply(RequestContextMiddleware).forRoutes('{*splat}');
  }
}
