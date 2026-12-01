import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiCreatedResponse,
  ApiForbiddenResponse,
  ApiOkResponse,
  ApiOperation,
  ApiServiceUnavailableResponse,
  ApiTags,
  ApiTooManyRequestsResponse,
  ApiUnauthorizedResponse,
} from '@nestjs/swagger';
import type { Request, Response } from 'express';
import type { AuthenticatedUser } from '../auth/auth.types';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { JwtAuthGuard } from '../auth/guards/jwt-auth.guard';
import { RolesGuard } from '../auth/guards/roles.guard';
import { QrSigningKeyRecord } from '../db/schema';
import {
  QrKeyMetadataDto,
  QrKeysListResponseDto,
  QrPublicKeysResponseDto,
  QrTokenResponseDto,
  RotatedQrKeyResponseDto,
  RotateQrKeyDto,
} from './dto/qr.dto';
import { QrKeysService } from './qr-keys.service';
import { QrRateLimitException, QrService } from './qr.service';

function toMetadata(row: QrSigningKeyRecord): QrKeyMetadataDto {
  return {
    kid: row.kid,
    algorithm: row.algorithm,
    status: row.status,
    activatedAt: row.activatedAt,
    verifyUntil: row.verifyUntil,
    revokedAt: row.revokedAt,
  };
}

@ApiTags('Código QR')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard, RolesGuard)
@Controller('qr')
export class QrController {
  constructor(
    private readonly qrService: QrService,
    private readonly keysService: QrKeysService,
  ) {}

  @Post('token')
  @HttpCode(HttpStatus.CREATED)
  @Roles('USUARIO')
  @ApiOperation({
    summary: 'Emite un código QR firmado de vida corta para abordar el bus',
  })
  @ApiCreatedResponse({ type: QrTokenResponseDto })
  @ApiUnauthorizedResponse({ description: 'No autorizado' })
  @ApiForbiddenResponse({ description: 'Solo para el perfil Usuario activo' })
  @ApiTooManyRequestsResponse({
    description: 'Límite de códigos por minuto',
    headers: {
      'Retry-After': {
        description: 'Segundos de espera antes de volver a solicitar un código',
        schema: { type: 'integer', minimum: 1 },
      },
    },
  })
  @ApiServiceUnavailableResponse({
    description: 'Módulo QR deshabilitado o sin clave activa',
  })
  async issueToken(
    @CurrentUser() user: AuthenticatedUser,
    @Res({ passthrough: true }) response: Response,
  ): Promise<QrTokenResponseDto> {
    try {
      return await this.qrService.issueToken(user);
    } catch (error) {
      if (error instanceof QrRateLimitException) {
        response.setHeader('Retry-After', error.retryAfterSeconds);
      }
      throw error;
    }
  }

  @Get('public-keys')
  @Roles('BUS', 'ADMIN')
  @ApiOperation({
    summary:
      'Claves públicas para verificar los códigos QR sin conexión (app del Bus)',
  })
  @ApiOkResponse({ type: QrPublicKeysResponseDto })
  @ApiServiceUnavailableResponse({ description: 'Módulo QR deshabilitado' })
  async publicKeys(): Promise<QrPublicKeysResponseDto> {
    this.keysService.assertFeatureEnabled();
    const now = new Date();
    const rows = await this.keysService.listVerificationKeys(now);
    return {
      serverTime: now.toISOString(),
      clockSkewToleranceSeconds: this.keysService.getClockSkewSeconds(),
      offlineMaxSyncHours: this.keysService.getOfflineMaxSyncHours(),
      keys: rows.map((row) => ({
        kid: row.kid,
        algorithm: row.algorithm,
        publicKeyPem: row.publicKeyPem,
        publicKeyRawB64Url: row.publicKeyRawB64Url,
        status: row.status,
        activatedAt: row.activatedAt,
        verifyUntil: row.verifyUntil,
      })),
    };
  }
}

@ApiTags('Administración · claves QR')
@ApiBearerAuth('bearer')
@UseGuards(JwtAuthGuard, RolesGuard)
@Roles('ADMIN')
@Controller('admin/qr/keys')
export class AdminQrKeysController {
  constructor(private readonly keysService: QrKeysService) {}

  @Get()
  @ApiOperation({
    summary: 'Lista las claves de firma del QR (sin material privado)',
  })
  @ApiOkResponse({ type: QrKeysListResponseDto })
  async list(): Promise<QrKeysListResponseDto> {
    const rows = await this.keysService.listKeys();
    return { items: rows.map(toMetadata) };
  }

  @Post('rotate')
  @HttpCode(HttpStatus.CREATED)
  @ApiOperation({
    summary:
      'Rota la clave de firma: la anterior queda solo para verificar o se revoca',
  })
  @ApiCreatedResponse({ type: RotatedQrKeyResponseDto })
  @ApiServiceUnavailableResponse({
    description: 'Falta la clave de cifrado del módulo QR',
  })
  async rotate(
    @Body() dto: RotateQrKeyDto,
    @CurrentUser() user: AuthenticatedUser,
    @Req() req: Request,
  ): Promise<RotatedQrKeyResponseDto> {
    const created = await this.keysService.rotate(
      {
        graceHours: dto.graceHours ?? 72,
        emergencyRevokePrevious: dto.emergencyRevokePrevious ?? false,
      },
      { userId: user.userId, role: user.role, ip: req.ip },
    );
    return {
      ...toMetadata(created),
      publicKeyPem: created.publicKeyPem,
      publicKeyRawB64Url: created.publicKeyRawB64Url,
    };
  }
}
