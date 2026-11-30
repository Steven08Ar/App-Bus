import { Controller, Get, Query, UseGuards } from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiProperty,
  ApiPropertyOptional,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { IsIn, IsOptional } from 'class-validator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { tripStatuses, type TripStatus } from '../db/schema';
import { PageResponse } from '../fleet/fleet.responses';
import { AdminTripsService } from './admin-trips.service';
import { OperationalQuery } from './operational-query.dto';
import { TripResponse } from './trips.responses';

export class AdminTripsQuery extends OperationalQuery {
  @ApiPropertyOptional({ enum: tripStatuses })
  @IsOptional()
  @IsIn(tripStatuses)
  status?: TripStatus;
}

class AdminTripItem extends TripResponse {
  @ApiProperty() busCode!: string;
  @ApiProperty() plate!: string;
  @ApiProperty() routeCode!: string;
  @ApiProperty() routeName!: string;
  @ApiProperty({ type: Number, nullable: true }) lastRouteFraction!:
    number | null;
  @ApiProperty({ type: Date, nullable: true }) lastPositionAt!: Date | null;
}

class AdminTripsResponse extends PageResponse {
  @ApiProperty({ type: [AdminTripItem] }) items!: AdminTripItem[];
}

@ApiTags('Administración de viajes')
@ApiBearerAuth()
@ApiBadRequestResponse({ description: 'Filtros inválidos' })
@ApiUnauthorizedResponse({ description: 'Se requiere una sesión válida' })
@ApiForbiddenResponse({ description: 'Restringido al rol ADMIN' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/trips')
export class AdminTripsController {
  constructor(private readonly admin: AdminTripsService) {}

  @Get()
  @ApiOkResponse({ type: AdminTripsResponse })
  list(
    @Query() query: AdminTripsQuery,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.admin.list(query, user);
  }
}
