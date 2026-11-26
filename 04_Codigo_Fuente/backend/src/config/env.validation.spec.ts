import { parseCorsOrigins, validateEnv } from './env.validation';

describe('validateEnv', () => {
  const validConfig: Record<string, unknown> = {
    NODE_ENV: 'development',
    PORT: '3000',
    DATABASE_URL: 'postgresql://appbus:clave@localhost:5434/appbus',
    CORS_ORIGINS: 'http://localhost:3001, http://localhost:5173',
    JWT_ACCESS_SECRET: 'secreto-de-prueba-con-mas-de-32-caracteres',
    JWT_ACCESS_TTL_SECONDS: '900',
    REFRESH_TTL_DAYS: '30',
    PRIVACY_POLICY_VERSION: '0.1.0-borrador',
    PRIVACY_HMAC_SECRET: 'secreto-hmac-prueba-min-16',
    FEATURE_QR_BOARDING_ENABLED: 'true',
    THROTTLE_TTL: '60000',
    THROTTLE_LIMIT: '120',
    THROTTLE_LOGIN_LIMIT: '10',
    THROTTLE_REGISTER_LIMIT: '5',
    THROTTLE_REFRESH_LIMIT: '10',
    RETENTION_REFRESH_TOKENS_DAYS: '7',
    RETENTION_BUS_POSITIONS_DAYS: '30',
    RETENTION_BOARDINGS_DAYS: '30',
    RETENTION_AUDIT_LOGS_DAYS: '90',
  };

  it('valida una configuración correcta y aplica tipos', () => {
    const result = validateEnv(validConfig);
    expect(result.PORT).toBe(3000);
    expect(result.JWT_ACCESS_TTL_SECONDS).toBe(900);
    expect(result.FEATURE_QR_BOARDING_ENABLED).toBe(true);
    expect(result.THROTTLE_TTL).toBe(60000);
    expect(result.THROTTLE_LIMIT).toBe(120);
    expect(result.THROTTLE_REGISTER_LIMIT).toBe(5);
    expect(result.REFRESH_TTL_DAYS).toBe(30);
    expect(result.RETENTION_AUDIT_LOGS_DAYS).toBe(90);
  });

  it('falla si falta DATABASE_URL o tiene esquema inválido', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        DATABASE_URL: 'mysql://localhost/db',
      }),
    ).toThrow(/DATABASE_URL/);
  });

  it('falla si JWT_ACCESS_SECRET o PRIVACY_HMAC_SECRET son muy cortos', () => {
    expect(() =>
      validateEnv({
        ...validConfig,
        JWT_ACCESS_SECRET: 'corto',
      }),
    ).toThrow(/JWT_ACCESS_SECRET/);

    expect(() =>
      validateEnv({
        ...validConfig,
        PRIVACY_HMAC_SECRET: 'corto',
      }),
    ).toThrow(/PRIVACY_HMAC_SECRET/);
  });

  it('parsea orígenes CORS correctamente', () => {
    expect(parseCorsOrigins('http://a.test, http://b.test ,')).toEqual([
      'http://a.test',
      'http://b.test',
    ]);
    expect(parseCorsOrigins('')).toEqual([]);
  });
});
