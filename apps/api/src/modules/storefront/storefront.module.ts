import { Module } from '@nestjs/common';
import { CatalogModule } from '../catalog/catalog.module';
import { DeliveryModule } from '../delivery/delivery.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { StorefrontCatalogService } from './storefront-catalog.service';
import { StorefrontController } from './storefront.controller';

@Module({
  imports: [IntegrationsModule, DeliveryModule, CatalogModule],
  controllers: [StorefrontController],
  providers: [StorefrontCatalogService],
})
export class StorefrontModule {}
