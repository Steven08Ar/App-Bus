import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNotFoundResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { type AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { AdminUsersService } from './admin-users.service';
import {
  AdminUserItemDto,
  CreateUserDto,
  ListUsersQueryDto,
  PaginatedAdminUsersDto,
  UpdateUserDto,
} from './dto/admin-users.dto';

@ApiTags('Admin Usuarios')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/users')
export class AdminUsersController {
  constructor(private readonly adminUsersService: AdminUsersService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista usuarios de forma paginada con filtros',
    description:
      'Permite paginar y filtrar por rol, estado activo y búsqueda libre sobre nombre o correo.',
  })
  @ApiOkResponse({ type: PaginatedAdminUsersDto })
  @ApiUnauthorizedResponse({ description: 'No autenticado' })
  @ApiForbiddenResponse({
    description: 'No autorizado (se requiere rol ADMIN)',
  })
  @ApiBadRequestResponse({ description: 'Parámetros de consulta inválidos' })
  listUsers(
    @Query() query: ListUsersQueryDto,
  ): Promise<PaginatedAdminUsersDto> {
    return this.adminUsersService.listUsers(query);
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Crea una nueva cuenta de usuario (USUARIO, BUS o ADMIN)',
    description:
      'Permite al administrador crear usuarios asignándoles cualquier rol y contraseña segura.',
  })
  @ApiCreatedResponse({ type: AdminUserItemDto })
  @ApiUnauthorizedResponse({ description: 'No autenticado' })
  @ApiForbiddenResponse({
    description: 'No autorizado (se requiere rol ADMIN)',
  })
  @ApiBadRequestResponse({ description: 'Cuerpo de petición inválido' })
  @ApiConflictResponse({ description: 'Correo electrónico ya registrado' })
  createUser(
    @Body() dto: CreateUserDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<AdminUserItemDto> {
    const ip = req.ip || req.socket.remoteAddress;
    return this.adminUsersService.createUser(dto, actor, ip);
  }

  @Get(':userId')
  @ApiOperation({
    summary: 'Obtiene los detalles de un usuario por su identificador UUID',
  })
  @ApiOkResponse({ type: AdminUserItemDto })
  @ApiUnauthorizedResponse({ description: 'No autenticado' })
  @ApiForbiddenResponse({
    description: 'No autorizado (se requiere rol ADMIN)',
  })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  getUserById(
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
  ): Promise<AdminUserItemDto> {
    return this.adminUsersService.getUserById(userId);
  }

  @Patch(':userId')
  @ApiOperation({
    summary: 'Actualiza nombre, rol, estado activo o contraseña de un usuario',
    description:
      'Si se degrada o desactiva al último administrador activo, responde 409. Al modificar rol, isActive=false o contraseña, revoca refresh tokens y desconecta sesiones WebSocket.',
  })
  @ApiOkResponse({ type: AdminUserItemDto })
  @ApiUnauthorizedResponse({ description: 'No autenticado' })
  @ApiForbiddenResponse({
    description: 'No autorizado (se requiere rol ADMIN)',
  })
  @ApiBadRequestResponse({ description: 'Cuerpo de petición inválido' })
  @ApiConflictResponse({
    description:
      'Conflicto: intento de desactivar o degradar al último administrador activo',
  })
  @ApiNotFoundResponse({ description: 'Usuario no encontrado' })
  updateUser(
    @Param('userId', new ParseUUIDPipe({ version: '4' })) userId: string,
    @Body() dto: UpdateUserDto,
    @CurrentUser() actor: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<AdminUserItemDto> {
    const ip = req.ip || req.socket.remoteAddress;
    return this.adminUsersService.updateUser(userId, dto, actor, ip);
  }
}
