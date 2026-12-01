import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
  MinLength,
} from 'class-validator';
import {
  CONSENT_TYPES,
  type ConsentType,
  ROLES,
  type Role,
} from '../auth.types';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export class RegisterDto {
  @ApiProperty({
    type: String,
    example: 'Laura Ejemplo',
    minLength: 2,
    maxLength: 120,
  })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name!: string;

  @ApiProperty({
    type: String,
    example: 'laura.ejemplo@universidad.edu.co',
    maxLength: 254,
  })
  @Transform(({ value }) => normalizeEmail(value))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    type: String,
    example: 'ClaveSeguraEjemplo2026!',
    minLength: 8,
    maxLength: 128,
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @ApiProperty({
    type: String,
    example: '0.1.0-borrador',
    description:
      'Versión vigente de la política de tratamiento de datos aceptada',
  })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  acceptedPrivacyVersion!: string;
}

export class LoginDto {
  @ApiProperty({ type: String, example: 'laura.ejemplo@universidad.edu.co' })
  @Transform(({ value }) => normalizeEmail(value))
  @IsEmail()
  email!: string;

  @ApiProperty({ type: String, example: 'ClaveSeguraEjemplo2026!' })
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  password!: string;
}

export class RefreshTokenDto {
  @ApiProperty({
    type: String,
    description: 'Token opaco de refresco vigente',
    maxLength: 128,
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  refreshToken!: string;
}

export class LogoutDto {
  @ApiPropertyOptional({
    type: String,
    description:
      'Token de refresco específico a revocar (requerido si allSessions es false)',
    maxLength: 128,
  })
  @IsOptional()
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  refreshToken?: string;

  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    description:
      'Si es true, revoca todas las sesiones activas y cierra sockets WS del usuario',
  })
  @IsOptional()
  @IsBoolean()
  allSessions?: boolean;
}

export class UpdateMeDto {
  @ApiPropertyOptional({
    type: String,
    example: 'Laura M. Ejemplo',
    minLength: 2,
    maxLength: 120,
  })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  @MinLength(2)
  @MaxLength(120)
  name?: string;

  @ApiPropertyOptional({
    type: String,
    description: 'Requerida únicamente al cambiar la contraseña',
  })
  @IsOptional()
  @IsString()
  @MinLength(1)
  @MaxLength(128)
  currentPassword?: string;

  @ApiPropertyOptional({ type: String, minLength: 8, maxLength: 128 })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword?: string;
}

export class CreateConsentDto {
  @ApiProperty({ type: String, enum: CONSENT_TYPES, example: 'BUS_LOCATION' })
  @IsIn(CONSENT_TYPES)
  consentType!: ConsentType;

  @ApiProperty({ type: String, example: '0.1.0-borrador', maxLength: 64 })
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(64)
  version!: string;
}

export class UserProfileDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, example: 'Laura Ejemplo' })
  name!: string;

  @ApiProperty({ type: String, example: 'laura.ejemplo@universidad.edu.co' })
  email!: string;

  @ApiProperty({ type: String, enum: ROLES, example: 'USUARIO' })
  role!: Role;

  @ApiProperty({ type: Boolean, example: true })
  isActive!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class AuthTokensResponseDto {
  @ApiProperty({ type: String })
  accessToken!: string;

  @ApiProperty({ type: String })
  refreshToken!: string;

  @ApiProperty({ type: Number, example: 900 })
  expiresIn!: number;

  @ApiProperty({ type: () => UserProfileDto })
  user!: UserProfileDto;
}

export class RefreshTokensResponseDto {
  @ApiProperty({ type: String })
  accessToken!: string;

  @ApiProperty({ type: String })
  refreshToken!: string;

  @ApiProperty({ type: Number, example: 900 })
  expiresIn!: number;
}

export class LogoutResponseDto {
  @ApiProperty({ type: Boolean, example: true })
  revoked!: boolean;
}

export class UserConsentDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, enum: CONSENT_TYPES, example: 'PRIVACY_POLICY' })
  consentType!: ConsentType;

  @ApiProperty({ type: String, example: '0.1.0-borrador' })
  version!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  acceptedAt!: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  revokedAt!: Date | null;
}

export class PrivacyPolicyVersionDto {
  @ApiProperty({ type: String, example: '0.1.0-borrador', maxLength: 64 })
  currentPrivacyPolicyVersion!: string;
}

export class UserConsentsListResponseDto extends PrivacyPolicyVersionDto {
  @ApiProperty({ type: () => [UserConsentDto] })
  items!: UserConsentDto[];
}
