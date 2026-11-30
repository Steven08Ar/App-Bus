import { ApiProperty } from '@nestjs/swagger';
import { LineStringDto, LocationDto } from './fleet.dto';

export class PageResponse {
  @ApiProperty() total!: number;
  @ApiProperty() page!: number;
  @ApiProperty() limit!: number;
}

export class BusResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() plate!: string;
  @ApiProperty() capacity!: number;
  @ApiProperty({ type: String, format: 'uuid', nullable: true })
  assignedOperatorUserId!: string | null;
  @ApiProperty() isActive!: boolean;
  @ApiProperty({ type: Date }) createdAt!: Date;
  @ApiProperty({ type: Date }) updatedAt!: Date;
}
export class BusPageResponse extends PageResponse {
  @ApiProperty({ type: [BusResponse] }) items!: BusResponse[];
}

export class StopResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) addressHint!: string | null;
  @ApiProperty({ type: LocationDto }) location!: LocationDto;
  @ApiProperty() isActive!: boolean;
}

class SearchStopResponse extends StopResponse {
  @ApiProperty({ type: Number, nullable: true }) distanceMeters!: number | null;
}

export class StopPageResponse extends PageResponse {
  @ApiProperty({ type: [SearchStopResponse] }) items!: SearchStopResponse[];
}

class RouteResponse {
  @ApiProperty({ format: 'uuid' }) id!: string;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) description!: string | null;
  @ApiProperty() colorHex!: string;
  @ApiProperty() lengthMeters!: number;
  @ApiProperty() isActive!: boolean;
}

class RouteListItem extends RouteResponse {
  @ApiProperty() stopsCount!: number;
}
export class RoutePageResponse extends PageResponse {
  @ApiProperty({ type: [RouteListItem] }) items!: RouteListItem[];
}

export class RouteStopResponse {
  @ApiProperty({ format: 'uuid' }) stopId!: string;
  @ApiProperty() sequence!: number;
  @ApiProperty() code!: string;
  @ApiProperty() name!: string;
  @ApiProperty({ type: String, nullable: true }) addressHint!: string | null;
  @ApiProperty({ type: LocationDto }) location!: LocationDto;
  @ApiProperty() lineFraction!: number;
  @ApiProperty() distanceFromStartMeters!: number;
  @ApiProperty() estimatedOffsetSeconds!: number;
}

export class RouteDetailResponse extends RouteResponse {
  @ApiProperty({ type: LineStringDto }) geometry!: LineStringDto;
  @ApiProperty({ type: [RouteStopResponse] }) stops!: RouteStopResponse[];
}

export class RouteStopsResponse {
  @ApiProperty({ format: 'uuid' }) routeId!: string;
  @ApiProperty({ type: [RouteStopResponse] }) items!: RouteStopResponse[];
}
