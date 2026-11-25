import { parseCorsOrigins, validateEnv } from './env.validation';

describe('validateEnv', () => {
  const validConfig: Record<string, unknown> = {
    NODE_ENV: 'development',
    PORT: '3000',
    DATABASE_URL: 'postgresql://appbus:clave@localhost:5432/appbus',
    CORS_ORIGINS: 'http://localhost:3001, http://localhost:5173',
    JWT_ACCESS_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres',
    JWT_ACCESS_TTL: '900s',
    REFRESH_TTL_DAYS: '30',
    THROTTLE_TTL: '60000',
    THROTTLE_LIMIT: '100',
    RETENTION_DAYS: '30',
  };

  it('valida una configuración correcta y aplica tipos', () => {
    const result = validateEnv(validConfig);
    expect(result.PORT).toBe(3000);
    expect(result.THROTTLE_TTL).toBe(60000);
    expect(result.REFRESH_TTL_DAYS).toBe(30);
    expect(result.RETENTION_DAYS).toBe(30);
  });

  it('falla si falta DATABASE_URL o tiene esquema inválido', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        DATABASE_URL: 'mysql://localhost/db',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('falla si JWT_ACCESS_SECRET es muy corto', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        JWT_ACCESS_SECRET: 'corto',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);
  });

  it('parsea orígenes CORS correctamente', () => {
    expect(parseCorsOrigins('http://a.test, http://b.test ,')).toEqual([
      'http://a.test',
      'http://b.test',
    ]);
    expect(parseCorsOrigins('')).toEqual([]);
  });
});
