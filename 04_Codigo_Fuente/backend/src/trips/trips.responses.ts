import { ApiProperty } from '@nestjs/swagger';
import { tripStatuses, type TripStatus } from '../db/schema';

class TripIdentity {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty({ format: 'uuid' }) busId!: string;
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty({ enum: tripStatuses }) status!: TripStatus;
  @ApiProperty({ type: Date }) startedAt!: Date;
}

export class TripResponse extends TripIdentity {
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  operatorUserId!: string | null;
  @ApiProperty({ type: Date, nullable: true }) endedAt!: Date | null;
}

class ActiveTripItem extends TripIdentity {
  @ApiProperty() busCode!: string;
  @ApiProperty() plate!: string;
  @ApiProperty() routeCode!: string;
}

class AvailableBus {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() plate!: string;
  @ApiProperty() capacity!: number;
}

class AvailableRoute {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
}

export class BusActiveTripResponse {
  @ApiProperty({ type: ActiveTripItem, nullable: true })
  activeTrip!: ActiveTripItem | null;
  @ApiProperty({ type: [AvailableBus] }) availableBuses!: AvailableBus[];
  @ApiProperty({ type: [AvailableRoute] }) availableRoutes!: AvailableRoute[];
}

export class AdminActiveTripsResponse {
  @ApiProperty({ type: [ActiveTripItem] }) items!: ActiveTripItem[];
}
