import { Module } from '@nestjs/common';
import { DeliveryModule } from '../delivery/delivery.module';
import { IntegrationsModule } from '../integrations/integrations.module';
import { StorefrontCatalogService } from './storefront-catalog.service';
import { StorefrontController } from './storefront.controller';

@Module({
  imports: [IntegrationsModule, DeliveryModule],
  controllers: [StorefrontController],
  providers: [StorefrontCatalogService],
})
export class StorefrontModule {}
