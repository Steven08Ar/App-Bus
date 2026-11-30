import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiTags,
  ApiCreatedResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import {
  LiveResponse,
  PositionBatchResponse,
  PositionResponse,
} from './telemetry.responses';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RouteFilterDto } from '../trips/trips.dto';
import { PositionBatchDto, PositionDto } from './telemetry.dto';
import { TelemetryService } from './telemetry.service';

const uuid = new ParseUUIDPipe({ version: '4' });
@ApiTags('Telemetry')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller()
export class TelemetryController {
  constructor(private readonly telemetry: TelemetryService) {}

  @Get('buses/live')
  @ApiOkResponse({ type: LiveResponse })
  @Roles('USUARIO', 'ADMIN')
  live(@Query() { routeId }: RouteFilterDto) {
    return this.telemetry.live(routeId);
  }

  @Post('trips/:tripId/positions')
  @ApiCreatedResponse({ type: PositionResponse })
  @Roles('BUS')
  addOne(
    @Param('tripId', uuid) tripId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() position: PositionDto,
  ) {
    return this.telemetry.addOne(tripId, user.userId, position);
  }

  @Post('trips/:tripId/positions/batch')
  @ApiOkResponse({ type: PositionBatchResponse })
  @HttpCode(200)
  @Roles('BUS')
  addBatch(
    @Param('tripId', uuid) tripId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: PositionBatchDto,
  ) {
    return this.telemetry.addBatch(tripId, user.userId, dto.positions);
  }
}
