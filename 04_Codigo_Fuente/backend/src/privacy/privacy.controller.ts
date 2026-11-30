import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiBadRequestResponse,
  ApiConflictResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import {
  DeleteMyDataDto,
  ListPrivacyRequestsQueryDto,
  PrivacyDeleteResponseDto,
  PrivacyExportResponseDto,
  PrivacyRequestsListResponseDto,
} from './dto/privacy.dto';
import { PrivacyService } from './privacy.service';

/** Operaciones costosas o sensibles: pocas por minuto y por cliente. */
const PRIVACY_RATE_LIMIT = { default: { limit: 10, ttl: 60_000 } };

@ApiTags('Privacidad')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('me/privacy')
export class MePrivacyController {
  constructor(private readonly privacyService: PrivacyService) {}

  @Get('export')
  @Throttle(PRIVACY_RATE_LIMIT)
  @ApiOperation({
    summary: 'Descarga todos los datos personales del titular en formato JSON',
  })
  @ApiOkResponse({ type: PrivacyExportResponseDto })
  @ApiUnauthorizedResponse({ description: 'No autorizado' })
  @ApiForbiddenResponse({ description: 'Cuenta inactiva' })
  @ApiTooManyRequestsResponse({ description: 'Demasiadas exportaciones' })
  export(
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<PrivacyExportResponseDto> {
    return this.privacyService.exportUserData({
      userId: user.userId,
      role: user.role,
      ip: req.ip,
    });
  }

  @Post('delete')
  @HttpCode(HttpStatus.OK)
  @Throttle(PRIVACY_RATE_LIMIT)
  @ApiOperation({
    summary:
      'Elimina la cuenta: la anonimiza y desvincula todos sus datos históricos',
  })
  @ApiOkResponse({ type: PrivacyDeleteResponseDto })
  @ApiBadRequestResponse({ description: 'Motivo de más de 300 caracteres' })
  @ApiUnauthorizedResponse({ description: 'Contraseña incorrecta' })
  @ApiConflictResponse({
    description: 'Último administrador activo o viaje en curso',
  })
  delete(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: DeleteMyDataDto,
    @Req() req: Request,
  ): Promise<PrivacyDeleteResponseDto> {
    // El motivo (dto.reason) no se guarda: el contrato exige descartarlo al completar.
    return this.privacyService.deleteAccount(
      { userId: user.userId, role: user.role, ip: req.ip },
      dto.currentPassword,
    );
  }
}

@ApiTags('Administración · privacidad')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/privacy-requests')
export class AdminPrivacyController {
  constructor(private readonly privacyService: PrivacyService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista las solicitudes de privacidad (sin correos ni motivos)',
  })
  @ApiOkResponse({ type: PrivacyRequestsListResponseDto })
  list(
    @Query() query: ListPrivacyRequestsQueryDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<PrivacyRequestsListResponseDto> {
    return this.privacyService.listRequests(
      {
        page: query.page ?? 1,
        limit: query.limit ?? 20,
        requestType: query.requestType,
        status: query.status,
      },
      { userId: user.userId, role: user.role, ip: req.ip },
    );
  }
}
