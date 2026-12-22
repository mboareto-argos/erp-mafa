import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { DeliveryModule } from '../delivery/delivery.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { InventoryModule } from '../inventory/inventory.module';
import { PaymentGatewayModule } from '../payments/gateway/payment-gateway.module';
import { SalesModule } from '../sales/sales.module';
import { StorefrontCatalogService } from './storefront-catalog.service';
import { StorefrontPaymentsService } from './storefront-payments.service';
import { StorefrontController } from './storefront.controller';

@Module({
  imports: [
    IntegrationsModule,
    DeliveryModule,
    CatalogModule,
    InventoryModule,
    SalesModule,
    PaymentGatewayModule,
  ],
  controllers: [StorefrontController],
  providers: [StorefrontCatalogService, StorefrontPaymentsService],
})
export class StorefrontModule {}
