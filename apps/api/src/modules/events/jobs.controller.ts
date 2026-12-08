import { Controller, Get, UseGuards } from '@nestjs/common';
import { CronSecretGuard } from './cron-secret.guard';
import { EventDispatcherService } from './event-dispatcher.service';

// Rota do Vercel Cron (apps/api/vercel.json), a cada minuto em produção.
// GET porque é o método que o Vercel Cron usa.
@Controller('jobs')
@UseGuards(CronSecretGuard)
export class JobsController {
  constructor(private readonly dispatcher: EventDispatcherService) {}

  @Get('dispatch')
  dispatch() {
    return this.dispatcher.run();
  }
}
