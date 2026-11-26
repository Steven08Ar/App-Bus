import { INestApplication } from '@nestjs/common';
import { DocumentBuilder, OpenAPIObject, SwaggerModule } from '@nestjs/swagger';

export function buildOpenApiDocument(app: INestApplication): OpenAPIObject {
  const config = new DocumentBuilder()
    .setTitle('App Bus API')
    .setDescription(
      'API central y servicio en tiempo real para el seguimiento de buses universitarios en el área metropolitana de Bucaramanga.',
    )
    .setVersion('1.0.0')
    .addBearerAuth(
      {
        type: 'http',
        scheme: 'bearer',
        bearerFormat: 'JWT',
        description: 'Token de acceso JWT obtenido al iniciar sesión',
      },
      'bearer',
    )
    .build();

  return SwaggerModule.createDocument(app, config);
}
