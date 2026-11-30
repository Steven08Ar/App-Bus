import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiTags,
  ApiCreatedResponse,
  ApiNoContentResponse,
  ApiOkResponse,
} from '@nestjs/swagger';
import {
  BusPageResponse,
  BusResponse,
  RouteDetailResponse,
  RoutePageResponse,
  RouteStopResponse,
  RouteStopsResponse,
  StopPageResponse,
  StopResponse,
} from './fleet.responses';
import { SecurityAuditService } from '../audit/security-audit.service';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import type { AuthenticatedUser } from '../auth/auth.types';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  CatalogQuery,
  CreateBusDto,
  CreateRouteDto,
  CreateStopDto,
  PageQuery,
  ReplaceRouteStopsDto,
  RoutesQuery,
  StopsQuery,
  UpdateBusDto,
  UpdateRouteDto,
  UpdateStopDto,
} from './fleet.dto';
import { FleetService } from './fleet.service';

const uuid = new ParseUUIDPipe({ version: '4' });

@ApiTags('Fleet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller()
export class FleetController {
  constructor(private readonly fleet: FleetService) {}

  @Get('routes')
  @ApiOkResponse({ type: RoutePageResponse })
  listRoutes(
    @Query() query: RoutesQuery,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fleet.listRoutes(
      query,
      user.role === 'ADMIN' && query.includeInactive === true,
    );
  }

  @Get('routes/:routeId')
  @ApiOkResponse({ type: RouteDetailResponse })
  getRoute(
    @Param('routeId', uuid) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.fleet.getRoute(id, user.role === 'ADMIN');
  }

  @Get('routes/:routeId/stops')
  @ApiOkResponse({ type: RouteStopsResponse })
  async listRouteStops(
    @Param('routeId', uuid) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const route = await this.fleet.getRoute(id, user.role === 'ADMIN');
    return { routeId: route.id, items: route.stops };
  }

  @Get('stops')
  @ApiOkResponse({ type: StopPageResponse })
  listStops(@Query() query: StopsQuery) {
    return this.fleet.listStops(query);
  }
}

@ApiTags('Admin fleet')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin')
export class AdminFleetController {
  constructor(
    private readonly fleet: FleetService,
    private readonly audit: SecurityAuditService,
  ) {}

  @Get('buses')
  @ApiOkResponse({ type: BusPageResponse })
  listBuses(@Query() query: CatalogQuery) {
    return this.fleet.listBuses(query);
  }

  @Get('buses/:busId')
  @ApiOkResponse({ type: BusResponse })
  getBus(@Param('busId', uuid) id: string) {
    return this.fleet.getBus(id);
  }

  @Post('buses')
  @ApiCreatedResponse({ type: BusResponse })
  async createBus(
    @Body() dto: CreateBusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const bus = await this.fleet.createBus(dto);
    await this.record(user, 'BUS_CREATED', 'BUS', bus.id);
    return bus;
  }

  @Patch('buses/:busId')
  @ApiOkResponse({ type: BusResponse })
  async updateBus(
    @Param('busId', uuid) id: string,
    @Body() dto: UpdateBusDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const bus = await this.fleet.updateBus(id, dto);
    await this.record(user, 'BUS_UPDATED', 'BUS', id);
    return bus;
  }

  @Delete('buses/:busId')
  @ApiNoContentResponse()
  @HttpCode(204)
  async removeBus(
    @Param('busId', uuid) id: string,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    await this.fleet.removeBus(id);
    await this.record(user, 'BUS_REMOVED', 'BUS', id);
  }

  @Get('routes')
  @ApiOkResponse({ type: RoutePageResponse })
  listRoutes(@Query() query: PageQuery) {
    return this.fleet.listRoutes(query, true);
  }

  @Post('routes')
  @ApiCreatedResponse({ type: RouteDetailResponse })
  async createRoute(
    @Body() dto: CreateRouteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const route = await this.fleet.createRoute(dto);
    await this.record(user, 'ROUTE_CREATED', 'ROUTE', route.id);
    return route;
  }

  @Patch('routes/:routeId')
  @ApiOkResponse({ type: RouteDetailResponse })
  async updateRoute(
    @Param('routeId', uuid) id: string,
    @Body() dto: UpdateRouteDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const route = await this.fleet.updateRoute(id, dto);
    await this.record(user, 'ROUTE_UPDATED', 'ROUTE', id);
    return route;
  }

  @Put('routes/:routeId/stops')
  @ApiOkResponse({ type: [RouteStopResponse] })
  async replaceRouteStops(
    @Param('routeId', uuid) id: string,
    @Body() dto: ReplaceRouteStopsDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const items = await this.fleet.replaceRouteStops(id, dto);
    await this.record(user, 'ROUTE_STOPS_REPLACED', 'ROUTE', id);
    return items;
  }

  @Get('stops')
  @ApiOkResponse({ type: StopPageResponse })
  listStops(@Query() query: CatalogQuery) {
    return this.fleet.listStops(query, true);
  }

  @Post('stops')
  @ApiCreatedResponse({ type: StopResponse })
  async createStop(
    @Body() dto: CreateStopDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const stop = await this.fleet.createStop(dto);
    await this.record(user, 'STOP_CREATED', 'STOP', stop.id);
    return stop;
  }

  @Patch('stops/:stopId')
  @ApiOkResponse({ type: StopResponse })
  async updateStop(
    @Param('stopId', uuid) id: string,
    @Body() dto: UpdateStopDto,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    const stop = await this.fleet.updateStop(id, dto);
    await this.record(user, 'STOP_UPDATED', 'STOP', id);
    return stop;
  }

  private record(
    user: AuthenticatedUser,
    eventType: string,
    targetType: string,
    targetId: string,
  ) {
    return this.audit.record({
      actorUserId: user.userId,
      actorRole: user.role,
      eventType,
      targetType,
      targetId,
      outcome: 'SUCCESS',
    });
  }
}
