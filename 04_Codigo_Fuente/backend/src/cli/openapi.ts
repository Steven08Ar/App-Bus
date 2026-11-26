import './cli-env';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { ConfigService } from '@nestjs/config';
import { NestFactory } from '@nestjs/core';
import { stringify as stringifyYaml } from 'yaml';
import { AppModule } from '../app.module';
import { configureApp } from '../app.setup';
import { buildOpenApiDocument } from '../openapi/build-openapi';

async function generateOpenApi(): Promise<void> {
  const app = await NestFactory.create(AppModule, {
    logger: ['error', 'warn'],
  });
  const configService = app.get(ConfigService);
  configureApp(app, configService, { enableWs: false, enableSwagger: false });

  const document = buildOpenApiDocument(app);
  const yamlContent = stringifyYaml(document);
  const outputPath = path.resolve(
    process.cwd(),
    '../../02_Documentacion/openapi.yaml',
  );

  fs.mkdirSync(path.dirname(outputPath), { recursive: true });
  fs.writeFileSync(outputPath, yamlContent, 'utf8');

  await app.close();
  console.log(`Especificación OpenAPI generada en ${outputPath}`);
}

generateOpenApi().catch((err: unknown) => {
  console.error('Error al generar openapi.yaml:', err);
  process.exit(1);
});
