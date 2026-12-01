import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Patch,
  Post,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBadRequestResponse,
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiTags,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import { AuthService } from './auth.service';
import type { AuthenticatedUser } from './auth.types';
import { CurrentUser } from './decorators/current-user.decorator';
import {
  CreateConsentDto,
  UpdateMeDto,
  UserConsentDto,
  UserConsentsListResponseDto,
  UserProfileDto,
} from './dto/auth.dto';
import { JwtAuthGuard } from './guards/jwt-auth.guard';

@ApiTags('Perfil')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard)
@Controller('me')
export class MeController {
  constructor(private readonly authService: AuthService) {}

  @Get()
  @ApiOperation({ summary: 'Obtiene el perfil del usuario autenticado' })
  @ApiOkResponse({ type: UserProfileDto })
  @ApiUnauthorizedResponse({ description: 'No autorizado' })
  @ApiForbiddenResponse({ description: 'Cuenta de usuario inactiva' })
  getMe(@CurrentUser() user: AuthenticatedUser): Promise<UserProfileDto> {
    return this.authService.getProfile(user.userId);
  }

  @Patch()
  @ApiOperation({
    summary: 'Actualiza el nombre o la contraseña del usuario autenticado',
  })
  @ApiOkResponse({ type: UserProfileDto })
  @ApiBadRequestResponse({
    description: 'Datos inválidos para actualizar el perfil',
  })
  @ApiUnauthorizedResponse({
    description: 'No autorizado o contraseña actual incorrecta',
  })
  @ApiForbiddenResponse({ description: 'Cuenta de usuario inactiva' })
  updateMe(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: UpdateMeDto,
  ): Promise<UserProfileDto> {
    return this.authService.updateProfile(user.userId, dto);
  }

  @Get('consents')
  @ApiOperation({
    summary: 'Lista los consentimientos registrados del usuario autenticado',
  })
  @ApiOkResponse({ type: UserConsentsListResponseDto })
  @ApiUnauthorizedResponse({ description: 'No autorizado' })
  async getConsents(
    @CurrentUser() user: AuthenticatedUser,
  ): Promise<UserConsentsListResponseDto> {
    const items = await this.authService.getConsents(user.userId);
    return {
      currentPrivacyPolicyVersion: this.authService.getPrivacyPolicyVersion(),
      items,
    };
  }

  @Post('consents')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary: 'Registra aceptación de consentimiento de privacidad o ubicación',
  })
  @ApiCreatedResponse({ type: UserConsentDto })
  @ApiBadRequestResponse({ description: 'Consentimiento o versión inválida' })
  @ApiUnauthorizedResponse({ description: 'No autorizado' })
  createConsent(
    @CurrentUser() user: AuthenticatedUser,
    @Body() dto: CreateConsentDto,
  ): Promise<UserConsentDto> {
    return this.authService.acceptConsent(user.userId, dto);
  }
}
