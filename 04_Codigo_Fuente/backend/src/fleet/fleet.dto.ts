import { ApiProperty, ApiPropertyOptional, PartialType } from '@nestjs/swagger';
import { Transform, Type } from 'class-transformer';
import {
  ArrayMaxSize,
  Equals,
  IsArray,
  IsBoolean,
  IsDefined,
  IsInt,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Length,
  Matches,
  Max,
  MaxLength,
  Min,
  ValidateIf,
  ValidateNested,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;
const queryNumber = ({ value }: { value: unknown }) =>
  typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
const queryBoolean = ({ value }: { value: unknown }) =>
  value === 'true' ? true : value === 'false' ? false : value;

export class PageQuery {
  @ApiPropertyOptional({
    default: 1,
    minimum: 1,
    maximum: 2147483647,
    type: Number,
  })
  @Transform(queryNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(2147483647)
  page = 1;

  @ApiPropertyOptional({ default: 20, minimum: 1, maximum: 100, type: Number })
  @Transform(queryNumber)
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(100)
  limit = 20;
}

export class RoutesQuery extends PageQuery {
  @ApiPropertyOptional({ type: Boolean })
  @Transform(queryBoolean)
  @IsOptional()
  @IsBoolean()
  includeInactive?: boolean;
}

export class CatalogQuery extends PageQuery {
  @ApiPropertyOptional({ type: Boolean })
  @Transform(queryBoolean)
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;

  @ApiPropertyOptional({ maxLength: 60, type: String })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;
}

export class StopsQuery extends PageQuery {
  @ApiPropertyOptional({ maxLength: 60, type: String })
  @Transform(trim)
  @IsOptional()
  @IsString()
  @MaxLength(60)
  q?: string;

  @ApiPropertyOptional({ minimum: -90, maximum: 90, type: Number })
  @Transform(queryNumber)
  @IsOptional()
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat?: number;

  @ApiPropertyOptional({ minimum: -180, maximum: 180, type: Number })
  @Transform(queryNumber)
  @IsOptional()
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng?: number;

  @ApiPropertyOptional({
    default: 800,
    minimum: 50,
    maximum: 5000,
    type: Number,
  })
  @Transform(queryNumber)
  @IsOptional()
  @IsNumber()
  @Min(50)
  @Max(5000)
  radiusMeters = 800;
}

export class LocationDto {
  @ApiProperty({ minimum: -90, maximum: 90 })
  @IsNumber()
  @Min(-90)
  @Max(90)
  lat!: number;

  @ApiProperty({ minimum: -180, maximum: 180 })
  @IsNumber()
  @Min(-180)
  @Max(180)
  lng!: number;
}

class CatalogDto {
  @ApiProperty({ maxLength: 32 })
  @Transform(trim)
  @IsString()
  @Length(1, 32)
  code!: string;

  @ApiPropertyOptional({ default: true, type: Boolean })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsBoolean()
  isActive?: boolean;
}

export class CreateBusDto extends CatalogDto {
  @ApiProperty({ maxLength: 20 })
  @Transform(trim)
  @IsString()
  @Length(1, 20)
  plate!: string;

  @ApiProperty({ minimum: 1, maximum: 200 })
  @IsInt()
  @Min(1)
  @Max(200)
  capacity!: number;

  @ApiPropertyOptional({ format: 'uuid', type: String, nullable: true })
  @IsOptional()
  @IsUUID('4')
  assignedOperatorUserId?: string | null;
}

export class UpdateBusDto extends PartialType(CreateBusDto, {
  skipNullProperties: false,
}) {}

export class LineStringDto {
  @ApiProperty({ enum: ['LineString'] })
  @Equals('LineString')
  type!: 'LineString';

  @ApiProperty({
    type: 'array',
    minItems: 2,
    items: {
      type: 'array',
      minItems: 2,
      maxItems: 2,
      items: { type: 'number' },
    },
  })
  @IsArray()
  coordinates!: [number, number][];
}

export class CreateRouteDto extends CatalogDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiPropertyOptional({ type: String, nullable: true })
  @IsOptional()
  @IsString()
  description?: string | null;

  @ApiPropertyOptional({ default: '#0F766E', type: String })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @Matches(/^#[\dA-Fa-f]{6}$/)
  colorHex?: string;

  @ApiProperty({ type: LineStringDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => LineStringDto)
  geometry!: LineStringDto;
}

export class UpdateRouteDto extends PartialType(CreateRouteDto, {
  skipNullProperties: false,
}) {}

export class CreateStopDto extends CatalogDto {
  @ApiProperty({ maxLength: 120 })
  @Transform(trim)
  @IsString()
  @Length(1, 120)
  name!: string;

  @ApiPropertyOptional({ maxLength: 180, type: String, nullable: true })
  @IsOptional()
  @IsString()
  @MaxLength(180)
  addressHint?: string | null;

  @ApiProperty({ type: LocationDto })
  @IsDefined()
  @ValidateNested()
  @Type(() => LocationDto)
  location!: LocationDto;
}

export class UpdateStopDto extends PartialType(CreateStopDto, {
  skipNullProperties: false,
}) {}

class RouteStopDto {
  @ApiProperty({ format: 'uuid' })
  @IsUUID('4')
  stopId!: string;

  @ApiProperty({ minimum: 1 })
  @IsInt()
  @Min(1)
  @Max(2147483647)
  sequence!: number;

  @ApiPropertyOptional({ default: 0, minimum: 0 })
  @ValidateIf((_object: unknown, value: unknown) => value !== undefined)
  @IsInt()
  @Min(0)
  @Max(2147483647)
  estimatedOffsetSeconds?: number;
}

export class ReplaceRouteStopsDto {
  @ApiProperty({ type: [RouteStopDto] })
  @IsArray()
  @ArrayMaxSize(2000)
  @ValidateNested({ each: true })
  @Type(() => RouteStopDto)
  stops!: RouteStopDto[];
}
