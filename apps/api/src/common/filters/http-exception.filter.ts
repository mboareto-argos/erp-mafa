import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
} from '@nestjs/common';
import type { Response } from 'express';
import { isDatabaseUnavailable } from '../errors/database-unavailable';
import { AppError } from '../errors/app-error';
import { describeError, writeLog } from '../observability/log';

// Formato de erro padrao TA-API-001 (docs/architecture/overview.md, secao
// 10.2): { error: { code, message, field?, details? } } — nunca stack trace
// ou erro tecnico cru exposto ao usuario final.
@Catch()
export class HttpExceptionFilter implements ExceptionFilter {
  catch(exception: unknown, host: ArgumentsHost) {
    const response = host.switchToHttp().getResponse<Response>();

    if (exception instanceof AppError) {
      const retryAfter = exception.details?.retryAfterSeconds;
      if (typeof retryAfter === 'number')
        response.setHeader('Retry-After', String(retryAfter));
      response.status(exception.getStatus()).json({
        error: {
          code: exception.code,
          message: exception.message,
          ...(exception.field ? { field: exception.field } : {}),
          ...(exception.details ? { details: exception.details } : {}),
        },
      });
      return;
    }

    if (exception instanceof HttpException) {
      const status = exception.getStatus();
      const body = exception.getResponse();
      response.status(status).json({
        error: {
          code: HttpStatus[status] ?? 'HTTP_ERROR',
          message: typeof body === 'string' ? body : exception.message,
        },
      });
      return;
    }

    // Detalhe técnico só no log, com o id de correlação da requisição.
    writeLog('error', 'unhandled_exception', describeError(exception));
    if (isDatabaseUnavailable(exception)) {
      response.setHeader('Retry-After', '60');
      response.status(HttpStatus.SERVICE_UNAVAILABLE).json({
        error: {
          code: 'SERVICE_UNAVAILABLE',
          message:
            'O sistema está fora do ar no momento. Tente de novo em alguns minutos.',
        },
      });
      return;
    }
    response.status(HttpStatus.INTERNAL_SERVER_ERROR).json({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Ocorreu um erro inesperado. Tente novamente em instantes.',
      },
    });
  }
}
