import { ApiProperty, PickType } from '@nestjs/swagger';
import { StopResponse } from '../fleet/fleet.responses';

class EtaStop extends PickType(StopResponse, [
  'id',
  'code',
  'name',
  'location',
] as const) {}

class Arrival {
  @ApiProperty({ format: 'uuid' }) tripId!: string;
  @ApiProperty({ format: 'uuid' }) busId!: string;
  @ApiProperty() busCode!: string;
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty() routeCode!: string;
  @ApiProperty() routeName!: string;
  @ApiProperty() distanceMeters!: number;
  @ApiProperty() etaSeconds!: number;
  @ApiProperty({ type: Date }) estimatedArrivalAt!: Date;
  @ApiProperty({
    enum: ['POSTGIS_EMA', 'SCHEDULE_FALLBACK', 'DEGRADED_OFF_ROUTE'],
  })
  calculationMethod!: string;
  @ApiProperty({ type: Date, nullable: true }) lastPositionAt!: Date | null;
}

export class EtaResponse {
  @ApiProperty({ type: Date }) serverTime!: Date;
  @ApiProperty({ type: EtaStop }) stop!: EtaStop;
  @ApiProperty({ type: [Arrival] }) arrivals!: Arrival[];
}
