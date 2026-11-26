import { Controller, Get } from '@nestjs/common';
import {
  ApiOkResponse,
  ApiOperation,
  ApiProperty,
  ApiServiceUnavailableResponse,
  ApiTags,
} from '@nestjs/swagger';
import { SkipThrottle } from '@nestjs/throttler';
import { HealthService, HealthStatus } from './health.service';

export class HealthResponseDto implements HealthStatus {
  @ApiProperty({ type: String, example: 'ok' })
  status!: 'ok';

  @ApiProperty({ type: String, example: '2026-11-25T23:00:00.000Z' })
  timestamp!: string;

  @ApiProperty({ type: String, example: 'up' })
  database!: 'up';

  @ApiProperty({ type: String, example: 'up' })
  postgis!: 'up';
}

@ApiTags('Salud')
@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly healthService: HealthService) {}

  @Get()
  @ApiOperation({
    summary: 'Verifica el estado del servicio, PostgreSQL y PostGIS',
  })
  @ApiOkResponse({ type: HealthResponseDto, description: 'Servicio operativo' })
  @ApiServiceUnavailableResponse({
    description: 'Base de datos o PostGIS no disponible',
  })
  check(): Promise<HealthStatus> {
    return this.healthService.check();
  }
}
