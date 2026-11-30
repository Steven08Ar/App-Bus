import { Global, Module } from '@nestjs/common';
import { PrivacyRegistry } from './privacy-registry.service';

/** Módulo global: cualquier módulo puede inyectar PrivacyRegistry sin importarlo. */
@Global()
@Module({
  providers: [PrivacyRegistry],
  exports: [PrivacyRegistry],
})
export class PrivacyRegistryModule {}
