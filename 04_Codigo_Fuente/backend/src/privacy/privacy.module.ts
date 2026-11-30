import { Module, OnModuleInit } from '@nestjs/common';
import { PrivacyRegistry } from '../privacy-registry/privacy-registry.service';
import { AccountPrivacyContributor } from './account-privacy.contributor';
import {
  AdminPrivacyController,
  MePrivacyController,
} from './privacy.controller';
import { PrivacyService } from './privacy.service';
import { RetentionService } from './retention.service';

/**
 * Derechos de los titulares (exportar y eliminar sus datos), consulta de
 * solicitudes por el Administrador y retención automática.
 */
@Module({
  controllers: [MePrivacyController, AdminPrivacyController],
  providers: [PrivacyService, RetentionService, AccountPrivacyContributor],
  exports: [PrivacyService, RetentionService],
})
export class PrivacyModule implements OnModuleInit {
  constructor(
    private readonly registry: PrivacyRegistry,
    private readonly accountContributor: AccountPrivacyContributor,
  ) {}

  onModuleInit(): void {
    this.registry.register(this.accountContributor);
  }
}
