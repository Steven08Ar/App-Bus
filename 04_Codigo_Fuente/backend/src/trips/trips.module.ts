import { Module, type OnModuleInit } from '@nestjs/common';
import { PrivacyRegistry } from '../privacy-registry/privacy-registry.service';
import { AdminTripsController } from './admin-trips.controller';
import { AdminTripsService } from './admin-trips.service';
import { RouteEvents } from './route-events.service';
import { TripsController } from './trips.controller';
import { TripsPrivacyContributor } from './trips-privacy.contributor';
import { TripsService } from './trips.service';

@Module({
  controllers: [TripsController, AdminTripsController],
  providers: [
    TripsService,
    RouteEvents,
    AdminTripsService,
    TripsPrivacyContributor,
  ],
  exports: [TripsService, RouteEvents],
})
export class TripsModule implements OnModuleInit {
  constructor(
    private readonly registry: PrivacyRegistry,
    private readonly contributor: TripsPrivacyContributor,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.contributor);
  }
}
