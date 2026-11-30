import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsISO8601,
  IsIn,
  IsNumber,
  IsUUID,
  Matches,
  Max,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { positionSources, type PositionSource } from '../db/schema';
import { LocationDto } from '../fleet/fleet.dto';

export class PositionDto extends LocationDto {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsUUID('4')
  clientPointId?: string;

  @ApiPropertyOptional({ type: Number, minimum: 0, maximum: 40 })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(40)
  speedMps?: number;

  @ApiPropertyOptional({ type: Number, minimum: 0, maximum: 360 })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(360)
  headingDeg?: number;

  @ApiPropertyOptional({ type: Number, minimum: 0, maximum: 500 })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsNumber()
  @Min(0)
  @Max(500)
  accuracyMeters?: number;

  @ApiProperty({ format: 'date-time' })
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/)
  recordedAt!: string;

  @ApiPropertyOptional({ enum: positionSources, default: 'PHONE' })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsIn(positionSources)
  source?: PositionSource;
}

export class WsPositionDto extends PositionDto {
  @IsUUID('4')
  tripId!: string;
}

export class RouteRoomDto {
  @IsUUID('4')
  routeId!: string;
}

export class PositionBatchDto {
  @ApiProperty({ type: [PositionDto], minItems: 1, maxItems: 200 })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(200)
  @ValidateNested({ each: true })
  @Type(() => PositionDto)
  positions!: PositionDto[];
}
