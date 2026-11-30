import {
  ArgumentsHost,
  Catch,
  ExceptionFilter,
  HttpException,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import { Response } from 'express';
import { redactSensitive } from '../logging/redact';

export interface ErrorResponseBody {
  statusCode: number;
  error: string;
  message: string | string[];
}

const STATUS_NAMES: Record<number, string> = {
  [HttpStatus.BAD_REQUEST]: 'Bad Request',
  [HttpStatus.UNAUTHORIZED]: 'Unauthorized',
  [HttpStatus.FORBIDDEN]: 'Forbidden',
  [HttpStatus.NOT_FOUND]: 'Not Found',
  [HttpStatus.CONFLICT]: 'Conflict',
  [HttpStatus.UNPROCESSABLE_ENTITY]: 'Unprocessable Entity',
  [HttpStatus.TOO_MANY_REQUESTS]: 'Too Many Requests',
  [HttpStatus.INTERNAL_SERVER_ERROR]: 'Internal Server Error',
  [HttpStatus.SERVICE_UNAVAILABLE]: 'Service Unavailable',
};

@Catch()
export class AllExceptionsFilter implements ExceptionFilter {
  private readonly logger = new Logger(AllExceptionsFilter.name);

  catch(exception: unknown, host: ArgumentsHost): void {
    const ctx = host.switchToHttp();
    const response = ctx.getResponse<Response>();

    const body = this.formatException(exception);
    response.status(body.statusCode).json(body);
  }

  private formatException(exception: unknown): ErrorResponseBody {
    if (exception instanceof HttpException) {
      const statusCode = exception.getStatus();
      const raw = exception.getResponse();
      const defaultError = STATUS_NAMES[statusCode] ?? 'Error';

      if (typeof raw === 'string') {
        return {
          statusCode,
          error: defaultError,
          message: raw,
        };
      }

      if (typeof raw === 'object' && raw !== null) {
        const record = raw as Record<string, unknown>;
        const message = this.extractMessage(record.message, exception.message);
        const error =
          typeof record.error === 'string' && record.error.length > 0
            ? record.error
            : defaultError;
        return {
          statusCode,
          error,
          message,
        };
      }

      return {
        statusCode,
        error: defaultError,
        message: exception.message,
      };
    }

    const trace =
      exception instanceof Error
        ? (exception.stack ?? exception.message)
        : String(exception);
    this.logger.error(
      'Excepción no controlada en petición HTTP',
      redactSensitive(trace),
    );

    return {
      statusCode: HttpStatus.INTERNAL_SERVER_ERROR,
      error: 'Internal Server Error',
      message: 'Error interno del servidor',
    };
  }

  private extractMessage(
    rawMessage: unknown,
    fallback: string,
  ): string | string[] {
    if (typeof rawMessage === 'string') {
      return rawMessage;
    }
    if (Array.isArray(rawMessage)) {
      const items = rawMessage.filter(
        (item): item is string => typeof item === 'string',
      );
      return items.length > 0 ? items : fallback;
    }
    return fallback;
  }
}
