import { ApiProperty } from '@nestjs/swagger';
import { LocationDto } from '../fleet/fleet.dto';

export class PositionResponse {
  @ApiProperty() accepted!: boolean;
  @ApiProperty() duplicate!: boolean;
  @ApiProperty({ format: 'uuid' }) tripId!: string;
  @ApiProperty({ type: LocationDto }) snappedPosition!: LocationDto;
  @ApiProperty() routeProgress!: number;
  @ApiProperty() offRoute!: boolean;
  @ApiProperty({ type: Date }) serverReceivedAt!: Date;
}

class PositionBatchError {
  @ApiProperty() index!: number;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  clientPointId!: string | null;
  @ApiProperty() message!: string;
}

export class PositionBatchResponse {
  @ApiProperty({ format: 'uuid' }) tripId!: string;
  @ApiProperty() acceptedCount!: number;
  @ApiProperty() duplicateCount!: number;
  @ApiProperty() rejectedCount!: number;
  @ApiProperty({ type: [PositionBatchError] }) errors!: PositionBatchError[];
}

class LiveBus {
  @ApiProperty({ format: 'uuid' }) tripId!: string;
  @ApiProperty({ format: 'uuid' }) busId!: string;
  @ApiProperty() busCode!: string;
  @ApiProperty() plate!: string;
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty() routeCode!: string;
  @ApiProperty() routeName!: string;
  @ApiProperty({ type: LocationDto }) position!: LocationDto;
  @ApiProperty({ type: LocationDto }) snappedPosition!: LocationDto;
  @ApiProperty() routeProgress!: number;
  @ApiProperty({ type: Number, nullable: true }) speedMps!: number | null;
  @ApiProperty({ type: Number, nullable: true }) headingDeg!: number | null;
  @ApiProperty() offRoute!: boolean;
  @ApiProperty() stale!: boolean;
  @ApiProperty({ type: Date }) lastPositionAt!: Date;
}

export class LiveResponse {
  @ApiProperty({ type: Date }) serverTime!: Date;
  @ApiProperty({ type: [LiveBus] }) items!: LiveBus[];
}
