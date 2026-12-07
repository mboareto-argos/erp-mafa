import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { StorefrontCatalogService } from './storefront-catalog.service';
import { StorefrontController } from './storefront.controller';

@Module({
  imports: [IntegrationsModule],
  controllers: [StorefrontController],
  providers: [StorefrontCatalogService],
})
export class StorefrontModule {}
