import {
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Query,
  UseGuards,
} from '@nestjs/common';
import { ApiBearerAuth, ApiTags, ApiOkResponse } from '@nestjs/swagger';
import { EtaResponse } from './eta.responses';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { RouteFilterDto } from '../trips/trips.dto';
import { EtaService } from './eta.service';

@ApiTags('ETA')
@ApiBearerAuth()
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('USUARIO', 'ADMIN')
@Controller('stops')
export class EtaController {
  constructor(private readonly eta: EtaService) {}

  @Get(':stopId/eta')
  @ApiOkResponse({ type: EtaResponse })
  forStop(
    @Param('stopId', new ParseUUIDPipe({ version: '4' })) stopId: string,
    @Query() query: RouteFilterDto,
  ) {
    return this.eta.forStop(stopId, query.routeId);
  }
}
