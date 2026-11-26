import { Body, Controller, HttpCode, HttpStatus, Post } from '@nestjs/common';
import {
  ApiConflictResponse,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiNoContentResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import {
  AuthTokensResponseDto,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
} from './dto/auth.dto';

@ApiTags('Autenticación')
@Controller('auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({ summary: 'Registra un usuario nuevo con rol USUARIO' })
  @ApiCreatedResponse({
    type: AuthTokensResponseDto,
    description: 'Usuario registrado',
  })
  @ApiConflictResponse({
    description: 'El correo electrónico ya está registrado',
  })
  register(@Body() dto: RegisterDto): Promise<AuthTokensResponseDto> {
    return this.authService.register(dto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Inicia sesión y emite tokens de acceso y refresco',
  })
  @ApiOkResponse({
    type: AuthTokensResponseDto,
    description: 'Sesión iniciada',
  })
  @ApiUnauthorizedResponse({ description: 'Credenciales inválidas' })
  @ApiForbiddenResponse({ description: 'Cuenta de usuario inactiva' })
  login(@Body() dto: LoginDto): Promise<AuthTokensResponseDto> {
    return this.authService.login(dto);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({
    summary: 'Rota el token de refresco y emite un nuevo token de acceso',
  })
  @ApiOkResponse({
    type: AuthTokensResponseDto,
    description: 'Tokens renovados',
  })
  @ApiUnauthorizedResponse({
    description: 'Token de refresco inválido, expirado o revocado',
  })
  @ApiForbiddenResponse({ description: 'Cuenta de usuario inactiva' })
  refresh(@Body() dto: RefreshTokenDto): Promise<AuthTokensResponseDto> {
    return this.authService.refresh(dto);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  @ApiOperation({ summary: 'Revoca el token de refresco indicado' })
  @ApiNoContentResponse({ description: 'Sesión cerrada' })
  logout(@Body() dto: LogoutDto): Promise<void> {
    return this.authService.logout(dto);
  }
}
