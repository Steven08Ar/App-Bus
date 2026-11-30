import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { sql, type SQL, type SQLWrapper } from 'drizzle-orm';

export interface Location {
  lat: number;
  lng: number;
}

@Injectable()
export class OperatingArea {
  constructor(private readonly config: ConfigService) {}

  assert({ lat, lng }: Location): void {
    if (
      lat < this.config.get<number>('GEO_MIN_LAT', 6.85) ||
      lat > this.config.get<number>('GEO_MAX_LAT', 7.35) ||
      lng < this.config.get<number>('GEO_MIN_LNG', -73.35) ||
      lng > this.config.get<number>('GEO_MAX_LNG', -72.95)
    ) {
      throw new UnprocessableEntityException(
        'Ubicación fuera del área operativa',
      );
    }
  }
}

export function point({ lat, lng }: Location): SQL {
  return sql`ST_SetSRID(ST_MakePoint(${lng}, ${lat}), 4326)`;
}

export function location(geometry: SQLWrapper): SQL<Location> {
  return sql<Location>`jsonb_build_object('lat', ST_Y(${geometry}), 'lng', ST_X(${geometry}))`;
}

export function nullableLocation(geometry: SQLWrapper): SQL<Location | null> {
  return sql<Location | null>`CASE WHEN ${geometry} IS NOT NULL THEN ${location(geometry)} END`;
}
