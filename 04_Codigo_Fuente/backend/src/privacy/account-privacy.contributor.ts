import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, isNotNull, lt, or } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import {
  privacyRequests,
  refreshTokens,
  securityAuditLogs,
} from '../db/schema';
import type { PrivacyContributor } from '../privacy-registry/privacy-contributor';

const MS_PER_DAY = 24 * 60 * 60 * 1000;

/**
 * Datos de cuenta, sesiones, auditoría y solicitudes de privacidad.
 * La exportación y la supresión de estas tablas las hace PrivacyService
 * directamente; aquí solo se purga lo vencido.
 */
@Injectable()
export class AccountPrivacyContributor implements PrivacyContributor {
  readonly key = 'account';

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly configService: ConfigService,
  ) {}

  exportUserData(): Promise<undefined> {
    return Promise.resolve(undefined);
  }

  anonymizeUser(): Promise<void> {
    return Promise.resolve();
  }

  async purgeExpired(now: Date): Promise<number> {
    const tokensCutoff = this.cutoff(now, 'RETENTION_REFRESH_TOKENS_DAYS', 7);
    const auditCutoff = this.cutoff(now, 'RETENTION_AUDIT_LOGS_DAYS', 90);
    const requestsCutoff = this.cutoff(
      now,
      'RETENTION_PRIVACY_REQUESTS_DAYS',
      365,
    );

    // Tokens de refresco vencidos o revocados hace más del plazo.
    const tokens = await this.db
      .delete(refreshTokens)
      .where(
        or(
          lt(refreshTokens.expiresAt, tokensCutoff),
          and(
            isNotNull(refreshTokens.revokedAt),
            lt(refreshTokens.revokedAt, tokensCutoff),
          ),
        ),
      )
      .returning({ id: refreshTokens.id });

    const audits = await this.db
      .delete(securityAuditLogs)
      .where(lt(securityAuditLogs.createdAt, auditCutoff))
      .returning({ id: securityAuditLogs.id });

    const requests = await this.db
      .delete(privacyRequests)
      .where(lt(privacyRequests.requestedAt, requestsCutoff))
      .returning({ id: privacyRequests.id });

    return tokens.length + audits.length + requests.length;
  }

  private cutoff(now: Date, key: string, fallbackDays: number): Date {
    const days = this.configService.get<number>(key) ?? fallbackDays;
    return new Date(now.getTime() - days * MS_PER_DAY);
  }
}
