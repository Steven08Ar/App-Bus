import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsIn, IsOptional, IsUUID, ValidateIf } from 'class-validator';
import type { EndStatus } from '../db/schema';

export class RouteFilterDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  routeId?: string;
}

export class StartTripDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  busId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  routeId!: string;
}

const endStatuses = ['FINALIZADO', 'CANCELADO'] as const;

export class EndTripDto {
  @ApiPropertyOptional({ enum: endStatuses, default: 'FINALIZADO' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsIn(endStatuses)
  status: EndStatus = 'FINALIZADO';
}
