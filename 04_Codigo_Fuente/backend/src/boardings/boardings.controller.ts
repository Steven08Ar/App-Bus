import {
  Body,
  Controller,
  Get,
  HttpCode,
  Post,
  Query,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminBoardingsService } from './admin-boardings.service';
import {
  AdminBoardingsQuery,
  AdminBoardingsResponse,
  BoardingBatchDto,
  BoardingBatchResponse,
} from './boardings.dto';
import { BoardingsService } from './boardings.service';

@ApiTags('Abordajes')
@ApiBearerAuth()
@ApiBadRequestResponse({ description: 'Datos de entrada inválidos' })
@ApiUnauthorizedResponse({ description: 'Se requiere una sesión válida' })
@ApiForbiddenResponse({ description: 'Rol sin permiso' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('boardings')
@Roles('BUS')
export class BoardingsController {
  constructor(private readonly boardings: BoardingsService) {}

  @Post('batch')
  @HttpCode(200)
  @ApiOkResponse({ type: BoardingBatchResponse })
  @ApiServiceUnavailableResponse({
    description: 'Abordajes por QR deshabilitados',
  })
  batch(@Body() dto: BoardingBatchDto, @CurrentUser() user: AuthenticatedUser) {
    return this.boardings.sync(dto.items, user);
  }
}

@ApiTags('Administración de abordajes')
@ApiBearerAuth()
@ApiBadRequestResponse({ description: 'Filtros inválidos' })
@ApiUnauthorizedResponse({ description: 'Se requiere una sesión válida' })
@ApiForbiddenResponse({ description: 'Restringido al rol ADMIN' })
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('admin/boardings')
@Roles('ADMIN')
export class AdminBoardingsController {
  constructor(private readonly admin: AdminBoardingsService) {}

  @Get()
  @ApiOkResponse({ type: AdminBoardingsResponse })
  list(
    @Query() query: AdminBoardingsQuery,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    return this.admin.list(query, user);
  }
}
