import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsInt, IsOptional, Max, Min } from 'class-validator';
import { QR_KEY_STATUSES, type QrKeyStatus } from '../../db/schema';

export class QrTokenResponseDto {
  @ApiProperty({
    type: String,
    description: 'Contenido del código QR: ab1.<payloadB64Url>.<firmaB64Url>',
  })
  qrToken!: string;

  @ApiProperty({ type: String, format: 'uuid' })
  jti!: string;

  @ApiProperty({ type: String, example: 'k-20261130-3fa2c1' })
  kid!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  issuedAt!: string;

  @ApiProperty({ type: String, format: 'date-time' })
  expiresAt!: string;

  @ApiProperty({ type: Number, example: 60 })
  ttlSeconds!: number;
}

export class QrPublicKeyDto {
  @ApiProperty({ type: String, example: 'k-20261130-3fa2c1' })
  kid!: string;

  @ApiProperty({ type: String, example: 'Ed25519' })
  algorithm!: string;

  @ApiProperty({ type: String, description: 'Clave pública SPKI en PEM' })
  publicKeyPem!: string;

  @ApiProperty({
    type: String,
    description: 'Clave pública cruda de 32 bytes en base64url sin relleno',
  })
  publicKeyRawB64Url!: string;

  @ApiProperty({ type: String, enum: ['ACTIVE', 'VERIFY_ONLY'] })
  status!: QrKeyStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  activatedAt!: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  verifyUntil!: Date | null;
}

export class QrPublicKeysResponseDto {
  @ApiProperty({ type: String, format: 'date-time' })
  serverTime!: string;

  @ApiProperty({ type: Number, example: 15 })
  clockSkewToleranceSeconds!: number;

  @ApiProperty({ type: Number, example: 72 })
  offlineMaxSyncHours!: number;

  @ApiProperty({ type: () => [QrPublicKeyDto] })
  keys!: QrPublicKeyDto[];
}

export class QrKeyMetadataDto {
  @ApiProperty({ type: String })
  kid!: string;

  @ApiProperty({ type: String, example: 'Ed25519' })
  algorithm!: string;

  @ApiProperty({ type: String, enum: QR_KEY_STATUSES })
  status!: QrKeyStatus;

  @ApiProperty({ type: String, format: 'date-time' })
  activatedAt!: Date;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  verifyUntil!: Date | null;

  @ApiPropertyOptional({ type: String, format: 'date-time', nullable: true })
  revokedAt!: Date | null;
}

export class QrKeysListResponseDto {
  @ApiProperty({ type: () => [QrKeyMetadataDto] })
  items!: QrKeyMetadataDto[];
}

export class RotateQrKeyDto {
  @ApiPropertyOptional({
    type: Number,
    default: 72,
    minimum: 0,
    maximum: 168,
    description:
      'Horas durante las que la clave saliente sigue sirviendo para verificar',
  })
  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(168)
  graceHours?: number;

  @ApiPropertyOptional({
    type: Boolean,
    default: false,
    description:
      'Revoca de inmediato la clave saliente (por ejemplo, si se sospecha que se filtró)',
  })
  @IsOptional()
  @IsBoolean()
  emergencyRevokePrevious?: boolean;
}

export class RotatedQrKeyResponseDto extends QrKeyMetadataDto {
  @ApiProperty({ type: String })
  publicKeyPem!: string;

  @ApiProperty({ type: String })
  publicKeyRawB64Url!: string;
}
