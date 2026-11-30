import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  IsBoolean,
  IsEmail,
  IsIn,
  IsInt,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import { ROLES, type Role } from '../../auth/auth.types';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function normalizeEmail(value: unknown): unknown {
  return typeof value === 'string' ? value.trim().toLowerCase() : value;
}

export class ListUsersQueryDto {
  @ApiPropertyOptional({
    type: Number,
    default: 1,
    minimum: 1,
    description: 'Número de página (>= 1)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @ApiPropertyOptional({
    type: Number,
    default: 20,
    minimum: 1,
    maximum: 100,
    description: 'Límite de elementos por página (1..100)',
  })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;

  @ApiPropertyOptional({
    enum: ROLES,
    description: 'Filtrar por rol de usuario',
  })
  @IsOptional()
  @IsIn(ROLES)
  role?: Role;

  @ApiPropertyOptional({
    type: Boolean,
    description: 'Filtrar por estado activo/inactivo',
  })
  @IsOptional()
  @Transform(({ value }: { value: unknown }) => {
    if (value === 'true' || value === true) return true;
    if (value === 'false' || value === false) return false;
    return value as boolean | undefined;
  })
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    type: String,
    description: 'Búsqueda por texto libre en nombre o correo electrónico',
  })
  @IsOptional()
  @Transform(({ value }) => trimString(value))
  @IsString()
  q?: string;
}

export class CreateUserDto {
  @ApiProperty({
    type: String,
    example: 'Carlos Administrador',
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
    example: 'carlos.admin@universidad.edu.co',
    maxLength: 254,
  })
  @Transform(({ value }) => normalizeEmail(value))
  @IsEmail()
  @MaxLength(254)
  email!: string;

  @ApiProperty({
    type: String,
    example: 'ClaveSeguraAdmin2026!',
    minLength: 8,
    maxLength: 128,
  })
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  password!: string;

  @ApiProperty({
    enum: ROLES,
    example: 'ADMIN',
    description: 'Rol asignado al usuario',
  })
  @IsIn(ROLES)
  role!: Role;

  @ApiPropertyOptional({
    type: Boolean,
    example: true,
    default: true,
    description: 'Estado activo de la cuenta',
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class UpdateUserDto {
  @ApiPropertyOptional({
    type: String,
    example: 'Carlos Actualizado',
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
    enum: ROLES,
    example: 'ADMIN',
    description: 'Nuevo rol del usuario',
  })
  @IsOptional()
  @IsIn(ROLES)
  role?: Role;

  @ApiPropertyOptional({
    type: Boolean,
    example: false,
    description: 'Nuevo estado de activación de la cuenta',
  })
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({
    type: String,
    example: 'NuevaClaveSegura2026!',
    minLength: 8,
    maxLength: 128,
    description: 'Nueva contraseña en texto claro para actualizar el hash',
  })
  @IsOptional()
  @IsString()
  @MinLength(8)
  @MaxLength(128)
  newPassword?: string;
}

export class AdminUserItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiProperty({ type: String, example: 'Carlos Administrador' })
  name!: string;

  @ApiProperty({ type: String, example: 'carlos.admin@universidad.edu.co' })
  email!: string;

  @ApiProperty({ enum: ROLES, example: 'ADMIN' })
  role!: Role;

  @ApiProperty({ type: Boolean, example: true })
  isActive!: boolean;

  @ApiProperty({ type: String, format: 'date-time' })
  createdAt!: Date;

  @ApiProperty({ type: String, format: 'date-time' })
  updatedAt!: Date;
}

export class PaginatedAdminUsersDto {
  @ApiProperty({ type: () => [AdminUserItemDto] })
  items!: AdminUserItemDto[];

  @ApiProperty({ type: Number, example: 42 })
  total!: number;

  @ApiProperty({ type: Number, example: 1 })
  page!: number;

  @ApiProperty({ type: Number, example: 20 })
  limit!: number;
}
