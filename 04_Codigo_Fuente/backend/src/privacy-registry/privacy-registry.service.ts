import { Injectable } from '@nestjs/common';
import type { PrivacyContributor } from './privacy-contributor';

/**
 * Registro de contribuyentes de privacidad. Cada módulo con datos personales se
 * registra en su onModuleInit:
 *
 *   constructor(private readonly registry: PrivacyRegistry) {}
 *   onModuleInit() { this.registry.register(this.miContribuyente); }
 */
@Injectable()
export class PrivacyRegistry {
  private readonly contributors = new Map<string, PrivacyContributor>();

  register(contributor: PrivacyContributor): void {
    if (this.contributors.has(contributor.key)) {
      throw new Error(
        `Ya existe un contribuyente de privacidad con la clave "${contributor.key}"`,
      );
    }
    this.contributors.set(contributor.key, contributor);
  }

  list(): PrivacyContributor[] {
    return [...this.contributors.values()];
  }
}
