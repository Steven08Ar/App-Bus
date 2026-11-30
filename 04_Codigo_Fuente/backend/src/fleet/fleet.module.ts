import { Module } from '@nestjs/common';
import { AdminFleetController, FleetController } from './fleet.controller';
import { FleetService } from './fleet.service';
import { OperatingArea } from './spatial';

@Module({
  controllers: [FleetController, AdminFleetController],
  providers: [FleetService, OperatingArea],
  exports: [OperatingArea],
})
export class FleetModule {}
