import { Module } from '@nestjs/common';
import { FleetModule } from '../fleet/fleet.module';
import { TripsModule } from '../trips/trips.module';
import { RouteTelemetryGateway } from './route-telemetry.gateway';
import { TelemetryController } from './telemetry.controller';
import { TelemetryService } from './telemetry.service';

@Module({
  imports: [FleetModule, TripsModule],
  controllers: [TelemetryController],
  providers: [TelemetryService, RouteTelemetryGateway],
})
export class TelemetryModule {}
