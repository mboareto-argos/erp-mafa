import { Module } from '@nestjs/common';
import { InventoryModule } from '../inventory/inventory.module';
import { SalesModule } from '../sales/sales.module';
import { TenancyModule } from '../tenancy/tenancy.module';
import { CronSecretGuard } from './cron-secret.guard';
import { EventDispatcherService } from './event-dispatcher.service';
import { EventsController } from './events.controller';
import { ImmediateDispatchService } from './immediate-dispatch.service';
import { JobsController } from './jobs.controller';

@Module({
  imports: [TenancyModule, SalesModule, InventoryModule],
  controllers: [EventsController, JobsController],
  providers: [
    EventDispatcherService,
    ImmediateDispatchService,
    CronSecretGuard,
  ],
  exports: [EventDispatcherService],
})
export class EventsModule {}
