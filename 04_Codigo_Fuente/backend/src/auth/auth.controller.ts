import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request } from 'express';
import { EndpointRateLimit } from '../common/guards/app-throttler.guard';
import { AuthService } from './auth.service';
import type { AuthenticatedUser } from './auth.types';
import { CurrentUser } from './decorators/current-user.decorator';
import {
  AuthTokensResponseDto,
  LoginDto,
  LogoutDto,
  LogoutResponseDto,
  RefreshTokenDto,
  RefreshTokensResponseDto,
  RegisterDto,
} from './dto/auth.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

const ONE_MINUTE_MS = 60_000;
const ONE_HOUR_MS = 3_600_000;

@ApiTags('Autenticación')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @EndpointRateLimit('THROTTLE_REGISTER_LIMIT', ONE_HOUR_MS)
  @ApiOperation({
    summary:
      'Registra un usuario nuevo con rol USUARIO y consentimiento de datos',
  })
  @ApiCreatedResponse({
    type: AuthTokensResponseDto,
    description: 'Usuario registrado',
  })
  @ApiBadRequestResponse({
    description: 'Datos inválidos o versión de política no vigente',
  })
  @ApiConflictResponse({
    description: 'El correo electrónico ya está registrado',
  })
  @ApiTooManyRequestsResponse({ description: 'Límite de registros excedido' })
  register(@Body() dto: RegisterDto): Promise<AuthTokensResponseDto> {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @EndpointRateLimit('THROTTLE_LOGIN_LIMIT', ONE_MINUTE_MS)
  @ApiOperation({
    summary: 'Inicia sesión y emite tokens de acceso y refresco',
  })
  @ApiOkResponse({
    type: AuthTokensResponseDto,
    description: 'Sesión iniciada',
  })
  @ApiUnauthorizedResponse({ description: 'Credenciales inválidas' })
  @ApiForbiddenResponse({ description: 'Cuenta de usuario inactiva' })
  @ApiTooManyRequestsResponse({ description: 'Límite de intentos excedido' })
  login(
    @Body() dto: LoginDto,
    @Req() req: Request,
  ): Promise<AuthTokensResponseDto> {
    return this.authService.login(dto, req.ip);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @EndpointRateLimit('THROTTLE_REFRESH_LIMIT', ONE_MINUTE_MS)
  @ApiOperation({
    summary: 'Rota el token de refresco y emite un nuevo token de acceso',
  })
  @ApiOkResponse({
    type: RefreshTokensResponseDto,
    description: 'Tokens renovados',
  })
  @ApiUnauthorizedResponse({
    description: 'Token de refresco inválido, expirado o revocado',
  })
  @ApiForbiddenResponse({ description: 'Cuenta de usuario inactiva' })
  @ApiTooManyRequestsResponse({
    description: 'Límite de renovaciones excedido',
  })
  refresh(
    @Body() dto: RefreshTokenDto,
    @Req() req: Request,
  ): Promise<RefreshTokensResponseDto> {
    return this.authService.refresh(dto, req.ip);
  }

  @Post('logout')
  @HttpCode(HttpStatus.OK)
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth('bearer')
  @ApiOperation({
    summary: 'Revoca el token de refresco indicado o todas las sesiones',
  })
  @ApiOkResponse({ type: LogoutResponseDto, description: 'Sesión cerrada' })
  @ApiBadRequestResponse({
    description: 'Falta refreshToken cuando allSessions es falso',
  })
  @ApiUnauthorizedResponse({ description: 'No autorizado' })
  logout(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: LogoutDto,
  ): Promise<LogoutResponseDto> {
    return this.authService.logout(user.userId, dto);
  }
}
