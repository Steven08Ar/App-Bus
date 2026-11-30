import { Module } from '@nestjs/common';
import { RouteEvents } from './route-events.service';
import { TripsController } from './trips.controller';
import { TripsService } from './trips.service';

@Module({
  controllers: [TripsController],
  providers: [TripsService, RouteEvents],
  exports: [TripsService, RouteEvents],
})
export class TripsModule {}
