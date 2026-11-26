import { INestApplication, ValidationPipe } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { WsAdapter } from '@nestjs/platform-ws';
import { SwaggerModule } from '@nestjs/swagger';
import helmet from 'helmet';
import { AllExceptionsFilter } from './common/filters/http-exception.filter';
import { parseCorsOrigins } from './config/env.validation';
import { buildOpenApiDocument } from './openapi/build-openapi';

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
  const { enableWs = true, enableSwagger = true } = options;

  app.use(helmet());

  const corsOrigins = parseCorsOrigins(
    configService.get<string>('CORS_ORIGINS'),
  );
  if (corsOrigins.includes('*')) {
    app.enableCors({ origin: '*', credentials: false });
  } else {
    app.enableCors({
      origin: corsOrigins.length > 0 ? corsOrigins : false,
      credentials: true,
    });
  }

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
