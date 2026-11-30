import {
  Body,
  Controller,
  Get,
  INestApplication,
  Post,
  Req,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import type { Request } from 'express';
import request from 'supertest';
import type { App } from 'supertest/types';
import { configureApp } from '../app.setup';
import { redactSensitive } from '../common/logging/redact';
import {
  findExampleSecretsInProduction,
  parseTrustProxy,
  validateEnv,
} from './env.validation';

const baseConfig: Record<string, unknown> = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://appbus:clave@localhost:5434/appbus',
  JWT_ACCESS_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres',
  PRIVACY_HMAC_SECRET: 'secreto-hmac-prueba-min-16',
};

describe('Configuración endurecida', () => {
  describe('TRUST_PROXY', () => {
    it('rechaza "true" porque permitiría falsear la IP', () => {
      expect(() => validateEnv({ ...baseConfig, TRUST_PROXY: 'true' })).toThrow(
        /TRUST_PROXY/,
      );
      expect(() =>
        validateEnv({ ...baseConfig, TRUST_PROXY: ' TRUE ' }),
      ).toThrow(/TRUST_PROXY/);
    });

    it('interpreta vacío, número de saltos y lista de direcciones', () => {
      expect(parseTrustProxy(undefined)).toBe(false);
      expect(parseTrustProxy('')).toBe(false);
      expect(parseTrustProxy('false')).toBe(false);
      expect(parseTrustProxy('1')).toBe(1);
      expect(parseTrustProxy('loopback, 10.0.0.0/8')).toBe(
        'loopback, 10.0.0.0/8',
      );
      expect(validateEnv({ ...baseConfig, TRUST_PROXY: '1' }).TRUST_PROXY).toBe(
        '1',
      );
    });
  });

  describe('secretos de ejemplo en producción', () => {
    it('impide arrancar en producción con los secretos de .env.example', () => {
      expect(() =>
        validateEnv({
          ...baseConfig,
          NODE_ENV: 'production',
          JWT_ACCESS_SECRET:
            'cambia-este-secreto-largo-para-desarrollo-minimo-32-caracteres',
        }),
      ).toThrow(/JWT_ACCESS_SECRET: en producción no se permite/);
    });

    it('los permite en desarrollo y acepta secretos propios en producción', () => {
      expect(() =>
        validateEnv({
          ...baseConfig,
          JWT_ACCESS_SECRET:
            'cambia-este-secreto-largo-para-desarrollo-minimo-32-caracteres',
        }),
      ).not.toThrow();
      expect(() =>
        validateEnv({
          ...baseConfig,
          NODE_ENV: 'production',
          JWT_ACCESS_SECRET: 'Zq8u4Lm2Vx9Pa7Kd3Tr6Wn1Yb5Hc0Jf8Gs4Ne2Qt',
          PRIVACY_HMAC_SECRET: 'Rk7Xw2Mp9Lq4Vt8Zs1',
        }),
      ).not.toThrow();
    });

    it('revisa también la clave del QR y la del administrador inicial', () => {
      const problems = findExampleSecretsInProduction({
        QR_KEY_ENCRYPTION_SECRET: 'clave-falso-de-desarrollo',
        SEED_ADMIN_PASSWORD: 'CambiaEstaClaveSegura123!',
      });
      expect(problems.join(' ')).toMatch(/QR_KEY_ENCRYPTION_SECRET/);
      expect(problems.join(' ')).toMatch(/SEED_ADMIN_PASSWORD/);
    });
  });

  describe('redacción de registros', () => {
    it('quita parámetros SQL, tokens Bearer y campos sensibles', () => {
      const text = [
        'Failed query: insert into "users" values ($1, $2)',
        'params: persona@ejemplo.invalid,$argon2id$v=19$m=19456',
        'Authorization: Bearer eyJhbGciOiJIUzI1NiJ9.abc.def',
        '{"refreshToken":"abc123","name":"visible"}',
        'password=secreta',
      ].join('\n');
      const redacted = redactSensitive(text);
      expect(redacted).not.toMatch(/persona@ejemplo\.invalid/);
      expect(redacted).not.toMatch(/argon2id/);
      expect(redacted).not.toMatch(/eyJhbGciOiJIUzI1NiJ9/);
      expect(redacted).not.toMatch(/abc123/);
      expect(redacted).not.toMatch(/secreta/);
      expect(redacted).toMatch(/Failed query/);
      expect(redacted).toMatch(/"name":"visible"/);
    });
  });

  describe('configureApp', () => {
    @Controller('prueba')
    class PruebaController {
      @Post('eco')
      eco(@Body() body: Record<string, unknown>): { keys: number } {
        return { keys: Object.keys(body).length };
      }

      @Get('ip')
      ip(@Req() req: Request): { ip: string | undefined } {
        return { ip: req.ip };
      }
    }

    async function createApp(
      env: Record<string, unknown>,
    ): Promise<INestApplication> {
      const moduleRef = await Test.createTestingModule({
        controllers: [PruebaController],
      }).compile();
      const app = moduleRef.createNestApplication();
      const config = {
        get: (key: string) => env[key],
      } as unknown as ConfigService;
      configureApp(app, config, { enableWs: false });
      await app.init();
      return app;
    }

    it('rechaza cuerpos JSON de más de 256 KB con 413', async () => {
      const app = await createApp({ NODE_ENV: 'development' });
      try {
        const big = { dato: 'x'.repeat(300 * 1024) };
        await request(app.getHttpServer() as App)
          .post('/api/v1/prueba/eco')
          .send(big)
          .expect(413);
        await request(app.getHttpServer() as App)
          .post('/api/v1/prueba/eco')
          .send({ dato: 'pequeño' })
          .expect(201);
      } finally {
        await app.close();
      }
    });

    it('con TRUST_PROXY=1 usa la IP del cliente indicada por el proxy', async () => {
      const app = await createApp({
        NODE_ENV: 'development',
        TRUST_PROXY: '1',
      });
      try {
        const res = await request(app.getHttpServer() as App)
          .get('/api/v1/prueba/ip')
          .set('X-Forwarded-For', '203.0.113.7')
          .expect(200);
        expect((res.body as { ip: string }).ip).toBe('203.0.113.7');
      } finally {
        await app.close();
      }
    });

    it('sin TRUST_PROXY ignora X-Forwarded-For', async () => {
      const app = await createApp({ NODE_ENV: 'development' });
      try {
        const res = await request(app.getHttpServer() as App)
          .get('/api/v1/prueba/ip')
          .set('X-Forwarded-For', '203.0.113.7')
          .expect(200);
        expect((res.body as { ip: string }).ip).not.toBe('203.0.113.7');
      } finally {
        await app.close();
      }
    });

    it('no publica /api/docs en producción salvo que se habilite', async () => {
      const prod = await createApp({ NODE_ENV: 'production' });
      try {
        await request(prod.getHttpServer() as App)
          .get('/api/docs')
          .expect(404);
      } finally {
        await prod.close();
      }

      const dev = await createApp({ NODE_ENV: 'development' });
      try {
        await request(dev.getHttpServer() as App)
          .get('/api/docs')
          .expect(200);
      } finally {
        await dev.close();
      }

      const prodOn = await createApp({
        NODE_ENV: 'production',
        SWAGGER_ENABLED: true,
      });
      try {
        await request(prodOn.getHttpServer() as App)
          .get('/api/docs')
          .expect(200);
      } finally {
        await prodOn.close();
      }
    });
  });
});
