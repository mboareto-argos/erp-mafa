import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { IntegrationAuthGuard } from './integration-auth.guard';
import { IntegrationClientsController } from './integration-clients.controller';
import { IntegrationClientsService } from './integration-clients.service';
import { IntegrationSettingsController } from './integration-settings.controller';

@Module({
  imports: [AuditModule],
  controllers: [IntegrationClientsController, IntegrationSettingsController],
  providers: [IntegrationClientsService, IntegrationAuthGuard],
  exports: [IntegrationAuthGuard],
})
export class IntegrationsModule {}
