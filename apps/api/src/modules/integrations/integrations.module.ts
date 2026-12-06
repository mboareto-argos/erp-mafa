import { Module } from '@nestjs/common';
import { AuditModule } from '../audit/audit.module';
import { IntegrationAuthGuard } from './integration-auth.guard';
import { IntegrationClientsController } from './integration-clients.controller';
import { IntegrationClientsService } from './integration-clients.service';

@Module({
  imports: [AuditModule],
  controllers: [IntegrationClientsController],
  providers: [IntegrationClientsService, IntegrationAuthGuard],
  exports: [IntegrationAuthGuard],
})
export class IntegrationsModule {}
