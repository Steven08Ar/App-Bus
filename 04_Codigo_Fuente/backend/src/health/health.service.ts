import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { Pool } from 'pg';
import { PG_POOL } from '../db/database.tokens';

export interface HealthStatus {
  status: 'ok';
  timestamp: string;
  database: 'up';
  postgis: 'up';
}

@Injectable()
export class HealthService {
  constructor(@Inject(PG_POOL) private readonly pool: Pool) {}

  async check(): Promise<HealthStatus> {
    try {
      await this.pool.query('SELECT 1');
    } catch {
      throw new ServiceUnavailableException('Base de datos no disponible');
    }

    try {
      const result = await this.pool.query<{ postgis_version: string }>(
        'SELECT PostGIS_Version() AS postgis_version',
      );
      if (!result.rows[0]?.postgis_version) {
        throw new Error('PostGIS sin versión');
      }
    } catch {
      throw new ServiceUnavailableException('Extensión PostGIS no disponible');
    }

    return {
      status: 'ok',
      timestamp: new Date().toISOString(),
      database: 'up',
      postgis: 'up',
    };
  }
}
