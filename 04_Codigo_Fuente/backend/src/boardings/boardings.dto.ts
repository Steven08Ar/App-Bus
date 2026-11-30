import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsISO8601,
  IsObject,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { PageResponse } from '../fleet/fleet.responses';
import {
  OperationalQuery,
  utcTimestampPattern,
} from '../trips/operational-query.dto';

export class BoardingEventDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  clientEventId!: string;

  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  tripId!: string;

  @ApiProperty()
  @IsString()
  qrToken!: string;

  @ApiProperty({ format: 'date-time' })
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(utcTimestampPattern)
  scannedAt!: string;

  @ApiPropertyOptional({ type: String, format: 'uuid', nullable: true })
  @IsOptional()
  @IsUUID('4')
  stopId?: string | null;

  @ApiPropertyOptional({ type: Boolean, default: false })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsBoolean()
  wasOffline?: boolean;
}

export class BoardingBatchDto {
  @ApiProperty({ type: [BoardingEventDto], minItems: 1, maxItems: 200 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @IsObject({ each: true })
  @ValidateNested({ each: true })
  @Type(() => BoardingEventDto)
  items!: BoardingEventDto[];
}

export const boardingStatuses = [
  'ACCEPTED',
  'DUPLICATE_EVENT',
  'REJECTED_EXPIRED',
  'REJECTED_SIGNATURE',
  'REJECTED_REPLAY',
  'REJECTED_INACTIVE_USER',
  'REJECTED_INVALID_TRIP',
  'REJECTED_DUPLICATE_IN_TRIP',
] as const;
export type BoardingStatus = (typeof boardingStatuses)[number];

export class BoardingResult {
  @ApiProperty({ format: 'uuid' }) clientEventId!: string;
  @ApiProperty({ enum: boardingStatuses }) status!: BoardingStatus;
  @ApiProperty({ type: String, format: 'uuid', nullable: true }) boardingId!:
    string | null;
  @ApiProperty({ type: String, nullable: true }) reason!: string | null;
}

export class BoardingBatchResponse {
  @ApiProperty() processed!: number;
  @ApiProperty() accepted!: number;
  @ApiProperty() duplicates!: number;
  @ApiProperty() rejected!: number;
  @ApiProperty({ type: [BoardingResult] }) results!: BoardingResult[];
}

export class AdminBoardingsQuery extends OperationalQuery {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsUUID('4')
  tripId?: string;
}

class AdminBoardingItem {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) tripId!: string;
  @ApiProperty() busCode!: string;
  @ApiProperty() routeCode!: string;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  passengerUserId!: string | null;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  operatorUserId!: string | null;
  @ApiProperty({ type: String, nullable: true }) stopCode!: string | null;
  @ApiProperty() wasOffline!: boolean;
  @ApiProperty({ type: Date }) scannedAt!: Date;
  @ApiProperty({ type: Date }) syncedAt!: Date;
}

export class AdminBoardingsResponse extends PageResponse {
  @ApiProperty({ type: [AdminBoardingItem] }) items!: AdminBoardingItem[];
}
