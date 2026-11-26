import { ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  it('retorna status ok cuando PostgreSQL y PostGIS responden', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ '?column?': 1 }] })
      .mockResolvedValueOnce({ rows: [{ postgis_version: '3.7 USE_GEOS=1' }] });
    const mockPool = { query } as unknown as Pool;

    const service = new HealthService(mockPool);
    const controller = new HealthController(service);

    const result = await controller.check();
    expect(result.status).toBe('ok');
    expect(result.database).toBe('up');
    expect(result.postgis).toBe('up');
    expect(typeof result.timestamp).toBe('string');
  });

  it('lanza ServiceUnavailableException cuando PostgreSQL falla', async () => {
    const mockPool = {
      query: jest.fn().mockRejectedValue(new Error('connection refused')),
    } as unknown as Pool;

    const service = new HealthService(mockPool);
    const controller = new HealthController(service);

    await expect(controller.check()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });

  it('lanza ServiceUnavailableException cuando PostGIS falla', async () => {
    const query = jest
      .fn()
      .mockResolvedValueOnce({ rows: [{ '?column?': 1 }] })
      .mockRejectedValueOnce(
        new Error('function postgis_version() does not exist'),
      );
    const mockPool = { query } as unknown as Pool;

    const service = new HealthService(mockPool);
    const controller = new HealthController(service);

    await expect(controller.check()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
