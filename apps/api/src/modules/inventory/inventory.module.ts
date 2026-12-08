import { Module } from '@nestjs/common';
import { TenancyModule } from '../tenancy/tenancy.module';
import { CatalogModule } from '../catalog/catalog.module';
import { InventoryService } from './inventory.service';
import { BalancesController } from './balances/balances.controller';
import { MovementsController } from './movements/movements.controller';
import { AdjustmentsController } from './adjustments/adjustments.controller';
import { LowStockController } from './low-stock/low-stock.controller';
import { InventoryCountsController } from './counts/inventory-counts.controller';
import { InventoryCountsService } from './counts/inventory-counts.service';
import { KitsController } from './kits/kits.controller';
import { KitsService } from './kits/kits.service';
import { FractioningController } from './fractioning/fractioning.controller';
import { FractioningService } from './fractioning/fractioning.service';
import { SiteAvailabilityService } from './availability/site-availability.service';

@Module({
  imports: [TenancyModule, CatalogModule],
  controllers: [
    BalancesController,
    MovementsController,
    AdjustmentsController,
    LowStockController,
    InventoryCountsController,
    KitsController,
    FractioningController,
  ],
  providers: [
    InventoryService,
    InventoryCountsService,
    KitsService,
    FractioningService,
    SiteAvailabilityService,
  ],
  exports: [InventoryService, KitsService, SiteAvailabilityService],
})
export class InventoryModule {}
