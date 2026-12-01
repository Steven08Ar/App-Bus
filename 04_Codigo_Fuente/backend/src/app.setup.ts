import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { WsAdapter } from '@nestjs/platform-ws';
import { SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { parseCorsOrigins, parseTrustProxy } from './config/env.validation';
import { buildOpenApiDocument } from './openapi/build-openapi';

/** Tamaño máximo del cuerpo HTTP (contrato de seguridad: <= 256 KB). */
export const HTTP_BODY_LIMIT = '256kb';

export interface ConfigureAppOptions {
  enableWs?: boolean;
  enableSwagger?: boolean;
}

export function parseWsIncomingMessage(
  rawData: unknown,
): { event: string; data: unknown } | undefined {
  try {
    let text: string;
    if (typeof rawData === 'string') {
      text = rawData;
    } else if (Buffer.isBuffer(rawData)) {
      text = rawData.toString('utf8');
    } else if (rawData instanceof ArrayBuffer) {
      text = Buffer.from(rawData).toString('utf8');
    } else {
      return undefined;
    }

    const parsed: unknown = JSON.parse(text);
    if (
      typeof parsed === 'object' &&
      parsed !== null &&
      'type' in parsed &&
      typeof parsed.type === 'string'
    ) {
      const message = parsed as { type: string; data?: unknown };
      return {
        event: message.type,
        data: message.data ?? {},
      };
    }
    return undefined;
  } catch {
    return undefined;
  }
}

export function configureApp(
  app: INestApplication,
  configService: ConfigService,
  options: ConfigureAppOptions = {},
): void {
  const swaggerByDefault =
    configService.get<string>('NODE_ENV') !== 'production' ||
    configService.get<boolean>('SWAGGER_ENABLED') === true;
  const { enableWs = true, enableSwagger = swaggerByDefault } = options;

  const httpAdapter = app.getHttpAdapter();
  if (httpAdapter.getType() === 'express') {
    const expressApp = app as NestExpressApplication;
    // Detrás de un proxy inverso, req.ip debe ser la IP real del cliente para
    // que los límites de peticiones no traten a todos como una sola IP.
    expressApp.set(
      'trust proxy',
      parseTrustProxy(configService.get<string>('TRUST_PROXY')),
    );
    expressApp.useBodyParser('json', { limit: HTTP_BODY_LIMIT });
    expressApp.useBodyParser('urlencoded', {
      limit: HTTP_BODY_LIMIT,
      extended: false,
    });
  }

  app.use(helmet());

  const corsOrigins = parseCorsOrigins(
    configService.get<string>('CORS_ORIGINS'),
  );
  const allowAnyOrigin = corsOrigins.includes('*');
  app.enableCors({
    origin: allowAnyOrigin ? '*' : corsOrigins.length > 0 ? corsOrigins : false,
    credentials: !allowAnyOrigin,
    exposedHeaders: ['Retry-After'],
  });

  app.setGlobalPrefix('api/v1');

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new AllExceptionsFilter());

  if (enableWs) {
    app.useWebSocketAdapter(
      new WsAdapter(app, {
        maxPayload: 16 * 1024,
        messageParser: parseWsIncomingMessage,
      }),
    );
  }

  if (enableSwagger) {
    const document = buildOpenApiDocument(app);
    SwaggerModule.setup('api/docs', app, document);
  }
}
