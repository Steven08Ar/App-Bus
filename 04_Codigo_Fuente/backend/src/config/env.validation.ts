import { plainToInstance, Transform } from 'class-transformer';
import {
  IsEmail,
  IsIn,
  IsInt,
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

export class EnvironmentVariables {
  @IsIn(NODE_ENVS)
  NODE_ENV: NodeEnv = 'development';

  @Transform(({ value }) =>
    value === undefined || value === '' ? 3000 : Number(value),
  )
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

  @IsString()
  @Matches(/^\d+(s|m|h|d)?$/, {
    message: 'JWT_ACCESS_TTL debe ser un número o duración como 900s, 15m, 1h',
  })
  JWT_ACCESS_TTL = '900s';

  @Transform(({ value }) =>
    value === undefined || value === '' ? 30 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(365)
  REFRESH_TTL_DAYS = 30;

  @Transform(({ value }) =>
    value === undefined || value === '' ? 60000 : Number(value),
  )
  @IsInt()
  @Min(1000)
  THROTTLE_TTL = 60000;

  @Transform(({ value }) =>
    value === undefined || value === '' ? 100 : Number(value),
  )
  @IsInt()
  @Min(1)
  THROTTLE_LIMIT = 100;

  @IsOptional()
  @IsEmail()
  ADMIN_EMAIL?: string;

  @IsOptional()
  @IsString()
  @MinLength(8)
  ADMIN_PASSWORD?: string;

  @IsOptional()
  @IsString()
  @MinLength(2)
  ADMIN_NAME?: string;

  @Transform(({ value }) =>
    value === undefined || value === '' ? 30 : Number(value),
  )
  @IsInt()
  @Min(1)
  @Max(3650)
  RETENTION_DAYS = 30;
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
