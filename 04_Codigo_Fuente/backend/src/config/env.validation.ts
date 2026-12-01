import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsNumber,
  IsOptional,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  MinLength,
  validateSync,
} from 'class-validator';

export const NODE_ENVS = ['development', 'test', 'production'] as const;
export type NodeEnv = (typeof NODE_ENVS)[number];

function toOptionalInt(defaultValue: number) {
  return ({ value }: { value: unknown }): number =>
    value === undefined || value === '' ? defaultValue : Number(value);
}

function toOptionalBoolean(defaultValue: boolean) {
  return ({ value }: { value: unknown }): unknown => {
    if (value === undefined || value === '') {
      return defaultValue;
    }
    if (typeof value === 'boolean') {
      return value;
    }
    if (typeof value === 'string') {
      const normalized = value.trim().toLowerCase();
      if (normalized === 'true' || normalized === '1') return true;
      if (normalized === 'false' || normalized === '0') return false;
    }
    return value;
  };
}

export class EnvironmentVariables {
  @IsOptional()
  @IsString()
  @MaxLength(64)
  BUS_LOCATION_CONSENT_VERSION?: string;

  @Transform(toOptionalInt(120))
  @IsInt()
  @Min(1)
  TELEMETRY_STALE_SECONDS = 120;

  @Transform(toOptionalInt(6.85))
  @IsNumber()
  @Min(-90)
  @Max(90)
  GEO_MIN_LAT = 6.85;

  @Transform(toOptionalInt(7.35))
  @IsNumber()
  @Min(-90)
  @Max(90)
  GEO_MAX_LAT = 7.35;

  @Transform(toOptionalInt(-73.35))
  @IsNumber()
  @Min(-180)
  @Max(180)
  GEO_MIN_LNG = -73.35;

  @Transform(toOptionalInt(-72.95))
  @IsNumber()
  @Min(-180)
  @Max(180)
  GEO_MAX_LNG = -72.95;

  @IsIn(NODE_ENVS)
  NODE_ENV: NodeEnv = 'development';

  @Transform(toOptionalInt(3000))
  @IsInt()
  @Min(1)
  @Max(65535)
  PORT = 3000;

  @IsString()
  @Matches(/^postgres(ql)?:\/\/.+/, {
    message: 'DATABASE_URL debe iniciar con postgres:// o postgresql://',
  })
  DATABASE_URL!: string;

  @IsOptional()
  @IsString()
  CORS_ORIGINS = '';

  /**
   * Proxies de confianza para Express ('trust proxy'): vacío o "false" para
   * ninguno, un número de saltos (por ejemplo "1" tras un único proxy) o una
   * lista de IP/subredes. "true" está prohibido: confiaría en cualquier cliente
   * y permitiría falsear la IP con X-Forwarded-For.
   */
  @IsOptional()
  @IsString()
  @Matches(/^(?!\s*true\s*$).*$/i, {
    message:
      'TRUST_PROXY no puede ser "true"; indica el número de proxies o sus direcciones',
  })
  TRUST_PROXY = '';

  /** Swagger en producción solo si se habilita expresamente. */
  @Transform(toOptionalBoolean(false))
  @IsBoolean()
  SWAGGER_ENABLED = false;

  @IsString()
  @MinLength(32, {
    message: 'JWT_ACCESS_SECRET debe tener al menos 32 caracteres',
  })
  JWT_ACCESS_SECRET!: string;

  @Transform(toOptionalInt(900))
  @IsInt()
  @Min(60)
  @Max(86400)
  JWT_ACCESS_TTL_SECONDS = 900;

  @Transform(toOptionalInt(30))
  @IsInt()
  @Min(1)
  @Max(365)
  REFRESH_TTL_DAYS = 30;

  @IsString()
  @IsNotEmpty()
  PRIVACY_POLICY_VERSION = '0.1.0-borrador';

  @IsString()
  @MinLength(16, {
    message: 'PRIVACY_HMAC_SECRET debe tener al menos 16 caracteres',
  })
  PRIVACY_HMAC_SECRET!: string;

  @Transform(toOptionalBoolean(true))
  @IsBoolean()
  FEATURE_QR_BOARDING_ENABLED = true;

  /**
   * Secreto maestro para cifrar la clave privada Ed25519 del QR (AES-256-GCM).
   * Opcional para no impedir el arranque de entornos sin QR; si falta, los
   * endpoints del QR responden 503.
   */
  @IsOptional()
  @IsString()
  @MinLength(32, {
    message: 'QR_KEY_ENCRYPTION_SECRET debe tener al menos 32 caracteres',
  })
  QR_KEY_ENCRYPTION_SECRET?: string;

  /** Vida del código QR en segundos (contrato: 30 a 90, por defecto 60). */
  @Transform(toOptionalInt(60))
  @IsInt()
  @Min(30)
  @Max(90)
  QR_TTL_SECONDS = 60;

  /** Tolerancia de deriva de reloj al verificar un QR (segundos). */
  @Transform(toOptionalInt(15))
  @IsInt()
  @Min(0)
  @Max(60)
  QR_CLOCK_SKEW_SECONDS = 15;

  /** Antigüedad máxima de un escaneo sin conexión al sincronizarlo (horas). */
  @Transform(toOptionalInt(72))
  @IsInt()
  @Min(1)
  @Max(168)
  QR_OFFLINE_MAX_SYNC_HOURS = 72;

  /** Códigos QR que un mismo usuario puede pedir por minuto. */
  @Transform(toOptionalInt(6))
  @IsInt()
  @Min(1)
  @Max(60)
  QR_TOKEN_RATE_LIMIT_PER_MINUTE = 6;

  @Transform(toOptionalInt(60000))
  @IsInt()
  @Min(1000)
  THROTTLE_TTL = 60000;

  @Transform(toOptionalInt(120))
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT = 120;

  @Transform(toOptionalInt(10))
  @IsInt()
  @Min(1)
  THROTTLE_LOGIN_LIMIT = 10;

  @Transform(toOptionalInt(5))
  @IsInt()
  @Min(1)
  THROTTLE_REGISTER_LIMIT = 5;

  @Transform(toOptionalInt(10))
  @IsInt()
  @Min(1)
  THROTTLE_REFRESH_LIMIT = 10;

  @Transform(toOptionalInt(30))
  @IsInt()
  @Min(1)
  THROTTLE_POLICY_VERSION_LIMIT = 30;

  @IsOptional()
  @IsEmail()
  SEED_ADMIN_EMAIL?: string;

  @IsOptional()
  @IsString()
  @MinLength(12)
  SEED_ADMIN_PASSWORD?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  SEED_ADMIN_NAME?: string;

  @IsOptional()
  @IsEmail()
  ADMIN_EMAIL?: string;

  @IsOptional()
  @IsString()
  @MinLength(12)
  ADMIN_PASSWORD?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  ADMIN_NAME?: string;

  @Transform(toOptionalInt(7))
  @IsInt()
  @Min(1)
  @Max(3650)
  RETENTION_REFRESH_TOKENS_DAYS = 7;

  @Transform(toOptionalInt(30))
  @IsInt()
  @Min(1)
  @Max(3650)
  RETENTION_BUS_POSITIONS_DAYS = 30;

  @Transform(toOptionalInt(30))
  @IsInt()
  @Min(1)
  @Max(3650)
  RETENTION_BOARDINGS_DAYS = 30;

  @Transform(toOptionalInt(30))
  @IsInt()
  @Min(1)
  @Max(3650)
  RETENTION_TRIP_OPERATOR_DAYS = 30;

  @Transform(toOptionalInt(90))
  @IsInt()
  @Min(1)
  @Max(3650)
  RETENTION_AUDIT_LOGS_DAYS = 90;

  /** Conservación de la evidencia de solicitudes de privacidad (pendiente de revisión legal). */
  @Transform(toOptionalInt(365))
  @IsInt()
  @Min(1)
  @Max(3650)
  RETENTION_PRIVACY_REQUESTS_DAYS = 365;

  /** Tarea diaria que purga lo vencido según los RETENTION_*_DAYS. */
  @Transform(toOptionalBoolean(true))
  @IsBoolean()
  RETENTION_JOB_ENABLED = true;

  /** Cada cuántos minutos se ejecuta la tarea de retención (por defecto, una vez al día). */
  @Transform(toOptionalInt(1440))
  @IsInt()
  @Min(5)
  @Max(10080)
  RETENTION_JOB_INTERVAL_MINUTES = 1440;
}

export function validateEnv(
  config: Record<string, unknown>,
): EnvironmentVariables {
  const validated = plainToInstance(EnvironmentVariables, config, {
    enableImplicitConversion: false,
  });

  const errors = validateSync(validated, {
    skipMissingProperties: false,
  });
  if (
    validated.GEO_MIN_LAT >= validated.GEO_MAX_LAT ||
    validated.GEO_MIN_LNG >= validated.GEO_MAX_LNG
  ) {
    throw new Error(
      'La envolvente operativa debe tener mínimos menores que sus máximos',
    );
  }

  const details = errors.map((err) => {
    const constraints = err.constraints
      ? Object.values(err.constraints).join('; ')
      : 'inválido';
    return `${err.property}: ${constraints}`;
  });

  if (validated.NODE_ENV === 'production') {
    details.push(...findExampleSecretsInProduction(config));
  }

  if (details.length > 0) {
    throw new Error(`Variables de entorno inválidas: ${details.join(' | ')}`);
  }

  return validated;
}

/** Variables secretas que nunca pueden quedarse con un valor de ejemplo en producción. */
export const PRODUCTION_SECRET_KEYS = [
  'JWT_ACCESS_SECRET',
  'PRIVACY_HMAC_SECRET',
  'QR_KEY_ENCRYPTION_SECRET',
  'SEED_ADMIN_PASSWORD',
  'ADMIN_PASSWORD',
] as const;

/**
 * Detecta secretos de ejemplo (los de .env.example contienen "cambia" o
 * "ejemplo") para impedir que un despliegue de producción arranque con ellos.
 */
export function findExampleSecretsInProduction(
  config: Record<string, unknown>,
): string[] {
  const problems: string[] = [];
  for (const key of PRODUCTION_SECRET_KEYS) {
    const value = config[key];
    if (
      typeof value === 'string' &&
      /cambia|ejemplo|change[-_ ]?me|falso/i.test(value)
    ) {
      problems.push(
        `${key}: en producción no se permite un valor de ejemplo; genera uno propio`,
      );
    }
  }
  return problems;
}

/** Convierte TRUST_PROXY al valor que espera Express en 'trust proxy'. */
export function parseTrustProxy(
  raw: string | undefined,
): false | number | string {
  const value = (raw ?? '').trim();
  if (value === '' || value.toLowerCase() === 'false') {
    return false;
  }
  if (/^\d+$/.test(value)) {
    return Number(value);
  }
  return value;
}

export function parseCorsOrigins(raw: string | undefined): string[] {
  if (!raw) {
    return [];
  }
  return raw
    .split(',')
    .map((origin) => origin.trim())
    .filter((origin) => origin.length > 0);
}
