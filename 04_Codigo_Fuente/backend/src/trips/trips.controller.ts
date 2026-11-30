import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiTags,
  ApiCreatedResponse,
  ApiExtraModels,
  ApiOkResponse,
  getSchemaPath,
} from '@nestjs/swagger';
import {
  AdminActiveTripsResponse,
  BusActiveTripResponse,
  TripResponse,
} from './trips.responses';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { EndTripDto, StartTripDto } from './trips.dto';
import { TripsService } from './trips.service';

@ApiTags('Trips')
@ApiExtraModels(BusActiveTripResponse, AdminActiveTripsResponse)
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('trips')
export class TripsController {
  constructor(private readonly trips: TripsService) {}

  @Get('active')
  @ApiOkResponse({
    schema: {
      oneOf: [
        { $ref: getSchemaPath(BusActiveTripResponse) },
        { $ref: getSchemaPath(AdminActiveTripsResponse) },
      ],
    },
  })
  @Roles('BUS', 'ADMIN')
  active(@CurrentUser() user: AuthenticatedUser) {
    return this.trips.active(user);
  }

  @Post('start')
  @ApiCreatedResponse({ type: TripResponse })
  @Roles('BUS')
  start(@CurrentUser() user: AuthenticatedUser, @Body() dto: StartTripDto) {
    return this.trips.start(user.userId, dto);
  }

  @Post(':tripId/end')
  @ApiOkResponse({ type: TripResponse })
  @HttpCode(200)
  @Roles('BUS', 'ADMIN')
  end(
    @Param('tripId', new ParseUUIDPipe({ version: '4' })) tripId: string,
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: EndTripDto,
  ) {
    return this.trips.end(tripId, user, dto?.status ?? 'FINALIZADO');
  }
}
