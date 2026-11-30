import { Module } from '@nestjs/common';
import { AdminQrKeysController, QrController } from './qr.controller';
import { QrKeysService } from './qr-keys.service';
import { QrService } from './qr.service';

/**
 * Códigos QR firmados (Ed25519) para el registro de abordaje.
 * Exporta QrKeysService: el módulo de abordajes usa createVerifier() para
 * validar los escaneos que sincroniza la app del Bus.
 */
@Module({
  controllers: [QrController, AdminQrKeysController],
  providers: [QrKeysService, QrService],
  exports: [QrKeysService],
})
export class QrModule {}
