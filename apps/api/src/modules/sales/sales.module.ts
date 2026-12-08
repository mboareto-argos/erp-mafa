import { DeliveryModule } from '../delivery/delivery.module';
import { OnlineOrdersController } from './orders/online-orders.controller';
import { OnlineOrdersService } from './orders/online-orders.service';
import { BackordersService } from './orders/backorders.service';
import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module';
import { InventoryModule } from '../inventory/inventory.module';
import { CashFlowModule } from '../cash-flow/cash-flow.module';
import { SalesController } from './sales.controller';
import { SalesService } from './sales.service';
import { ReceivablesModule } from '../receivables/receivables.module';
import { ReceiptsService } from './receipts/receipts.service';
import { PublicReceiptsController } from './receipts/public-receipts.controller';
import { CatalogModule } from '../catalog/catalog.module';
import { SiteSalesService } from './site/site-sales.service';
import { CustomerAdvancesService } from './advances/customer-advances.service';

@Module({
  imports: [
    TenancyModule,
    InventoryModule,
    CashFlowModule,
    ReceivablesModule,
    CatalogModule,
    DeliveryModule,
  ],
  controllers: [
    SalesController,
    PublicReceiptsController,
    OnlineOrdersController,
  ],
  providers: [
    SalesService,
    ReceiptsService,
    SiteSalesService,
    CustomerAdvancesService,
    OnlineOrdersService,
    BackordersService,
  ],
  exports: [
    SiteSalesService,
    CustomerAdvancesService,
    SalesService,
    OnlineOrdersService,
    BackordersService,
  ],
})
export class SalesModule {}
