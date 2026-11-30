import { BadRequestException } from '@nestjs/common';
import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsISO8601, IsOptional, IsUUID, Matches } from 'class-validator';
import { gte, lte, type SQLWrapper } from 'drizzle-orm';
import { PageQuery } from '../fleet/fleet.dto';

export const utcTimestampPattern =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;

export class OperationalQuery extends PageQuery {
  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  routeId?: string;

  @ApiPropertyOptional({ type: String, format: 'uuid' })
  @IsOptional()
  @IsUUID('4')
  busId?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(utcTimestampPattern)
  from?: string;

  @ApiPropertyOptional({ type: String, format: 'date-time' })
  @IsOptional()
  @IsISO8601({ strict: true, strictSeparator: true })
  @Matches(utcTimestampPattern)
  to?: string;
}

export function dateRange(column: SQLWrapper, from?: string, to?: string) {
  if (from && to && from > to) {
    throw new BadRequestException('from debe ser anterior o igual a to');
  }
  return [
    from ? gte(column, new Date(from)) : undefined,
    to ? lte(column, new Date(to)) : undefined,
  ];
}

export function retentionCutoff(now: Date, days: number): Date {
  return new Date(now.getTime() - days * 86400000);
}
