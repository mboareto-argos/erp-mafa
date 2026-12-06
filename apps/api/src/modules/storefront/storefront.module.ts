import { Module } from '@nestjs/common';
import { IntegrationsModule } from '../integrations/integrations.module';
import { StorefrontController } from './storefront.controller';

@Module({
  imports: [IntegrationsModule],
  controllers: [StorefrontController],
})
export class StorefrontModule {}
