import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';

async function bootstrap(): Promise<void> {
  const logger = new Logger('Bootstrap');
  const app = await NestFactory.create(AppModule);
  const configService = app.get(ConfigService);

  configureApp(app, configService);

  const port = configService.getOrThrow<number>('PORT');
  await app.listen(port);
  logger.log(
    `Backend escuchando en el puerto ${port} (prefijo /api/v1, docs en /api/docs)`,
  );
}

void bootstrap();
