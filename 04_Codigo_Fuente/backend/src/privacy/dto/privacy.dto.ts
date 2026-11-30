import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Max,
  MaxLength,
  Min,
} from 'class-validator';
import {
  PRIVACY_REQUEST_STATUSES,
  PRIVACY_REQUEST_TYPES,
  type PrivacyRequestStatus,
  type PrivacyRequestType,
} from '../../db/schema';

export class DeleteMyDataDto {
  @ApiProperty({
    type: String,
    description: 'Contraseña actual, para confirmar que es el titular',
  })
  @IsString()
  @IsNotEmpty()
  @MaxLength(128)
  currentPassword!: string;

  @ApiPropertyOptional({
    type: String,
    maxLength: 300,
    description:
      'Motivo opcional. No se conserva: se descarta al completar la solicitud. No incluyas datos sensibles.',
  })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  reason?: string;
}

export class PrivacyDeleteResponseDto {
  @ApiProperty({ type: String, format: 'uuid' })
  requestId!: string;

  @ApiProperty({ type: String, example: 'COMPLETADA' })
  status!: 'COMPLETADA';

  @ApiProperty({ type: String, format: 'date-time' })
  completedAt!: string;
}

export class PrivacyExportResponseDto {
  @ApiProperty({ type: String, format: 'date-time' })
  exportedAt!: string;

  @ApiProperty({ type: Object, description: 'Datos de la cuenta' })
  account!: Record<string, unknown>;

  @ApiProperty({ type: [Object] })
  consents!: Array<Record<string, unknown>>;

  @ApiProperty({ type: Number })
  activeSessionsCount!: number;

  @ApiProperty({ type: [Object] })
  privacyRequests!: Array<Record<string, unknown>>;

  @ApiPropertyOptional({
    type: [Object],
    description: 'Buses asignados (perfil Bus)',
  })
  assignedBuses?: Array<Record<string, unknown>>;

  @ApiPropertyOptional({
    type: [Object],
    description: 'Viajes operados (perfil Bus), sin datos de pasajeros',
  })
  operatedTrips?: Array<Record<string, unknown>>;

  @ApiPropertyOptional({
    type: [Object],
    description: 'Abordajes propios (perfil Usuario), sin datos del conductor',
  })
  boardings?: Array<Record<string, unknown>>;
}

export class ListPrivacyRequestsQueryDto {
  @ApiPropertyOptional({ type: Number, default: 1, minimum: 1 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @ApiPropertyOptional({ type: Number, default: 20, minimum: 1, maximum: 100 })
  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;

  @ApiPropertyOptional({ type: String, enum: PRIVACY_REQUEST_TYPES })
  @IsOptional()
  @IsIn(PRIVACY_REQUEST_TYPES)
  requestType?: PrivacyRequestType;

  @ApiPropertyOptional({ type: String, enum: PRIVACY_REQUEST_STATUSES })
  @IsOptional()
  @IsIn(PRIVACY_REQUEST_STATUSES)
  status?: PrivacyRequestStatus;
}

export class PrivacyRequestItemDto {
  @ApiProperty({ type: String, format: 'uuid' })
  id!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  userId!: string | null;

  @ApiProperty({ type: String, description: 'HMAC del correo del titular' })
  subjectRefHash!: string;

  @ApiProperty({ type: String, enum: PRIVACY_REQUEST_TYPES })
  requestType!: PrivacyRequestType;

  @ApiProperty({ type: String, enum: PRIVACY_REQUEST_STATUSES })
  status!: PrivacyRequestStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  requestedAt!: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  completedAt!: Date | null;

  @ApiPropertyOptional({ type: String, nullable: true })
  summary!: string | null;
}

export class PrivacyRequestsListResponseDto {
  @ApiProperty({ type: () => [PrivacyRequestItemDto] })
  items!: PrivacyRequestItemDto[];

  @ApiProperty({ type: Number })
  total!: number;

  @ApiProperty({ type: Number })
  page!: number;

  @ApiProperty({ type: Number })
  limit!: number;
}
