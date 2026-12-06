import { NestFactory } from '@nestjs/core';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './common/filters/http-exception.filter';
import { JsonLogger } from './common/observability/log';

async function bootstrap() {
  const onVercel = Boolean(process.env.VERCEL);
  const app = await NestFactory.create<NestExpressApplication>(AppModule, {
    // Logs em JSON em produção e prévia (ADR-0016); legível no dev local.
    ...(onVercel || process.env.LOG_FORMAT === 'json'
      ? { logger: new JsonLogger() }
      : {}),
  });
  app.disable('x-powered-by');
  // No Vercel, o X-Forwarded-For é reescrito pela borda: req.ip passa a ser o
  // IP real de quem chamou, usado pelo limite de requisições.
  if (onVercel) app.set('trust proxy', true);
  app.setGlobalPrefix('api/v1'); // convencao de API — docs/architecture/overview.md, secao 10.1
  app.useGlobalFilters(new HttpExceptionFilter());
  await app.listen(process.env.PORT ?? 3001);
}
void bootstrap();
