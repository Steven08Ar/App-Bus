import { plainToInstance, Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  Max,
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

  @Transform(toOptionalInt(90))
  @IsInt()
  @Min(1)
  @Max(3650)
  RETENTION_AUDIT_LOGS_DAYS = 90;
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

  if (errors.length > 0) {
    const details = errors
      .map((err) => {
        const constraints = err.constraints
          ? Object.values(err.constraints).join('; ')
          : 'inválido';
        return `${err.property}: ${constraints}`;
      })
      .join(' | ');
    throw new Error(`Variables de entorno inválidas: ${details}`);
  }

  return validated;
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
