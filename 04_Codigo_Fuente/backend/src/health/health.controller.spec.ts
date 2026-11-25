import { ServiceUnavailableException } from '@nestjs/common';
import { Pool } from 'pg';
import { HealthController } from './health.controller';
import { HealthService } from './health.service';

describe('HealthController', () => {
  it('retorna status ok cuando PostgreSQL responde SELECT 1', async () => {
    const mockPool = {
      query: jest.fn().mockResolvedValue({ rows: [{ '?column?': 1 }] }),
    } as unknown as Pool;

    const service = new HealthService(mockPool);
    const controller = new HealthController(service);

    const result = await controller.check();
    expect(result.status).toBe('ok');
    expect(result.database).toBe('up');
    expect(typeof result.timestamp).toBe('string');
  });

  it('lanza ServiceUnavailableException cuando la base de datos falla', async () => {
    const mockPool = {
      query: jest.fn().mockRejectedValue(new Error('connection refused')),
    } as unknown as Pool;

    const service = new HealthService(mockPool);
    const controller = new HealthController(service);

    await expect(controller.check()).rejects.toThrow(
      ServiceUnavailableException,
    );
  });
});
