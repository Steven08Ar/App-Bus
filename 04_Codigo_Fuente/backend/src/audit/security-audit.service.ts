import * as crypto from 'node:crypto';
import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { securityAuditLogs } from '../db/schema';

export type SecurityAuditOutcome = 'SUCCESS' | 'FAILURE' | 'BLOCKED';

export interface SecurityAuditEventInput {
  actorUserId?: string | null;
  actorRole?: string | null;
  eventType: string;
  targetType?: string | null;
  targetId?: string | null;
  outcome: SecurityAuditOutcome;
  ip?: string | null;
  metadata?: Record<string, unknown>;
}

@Injectable()
export class SecurityAuditService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly configService: ConfigService,
  ) {}

  hashIp(ip: string | null | undefined): string | null {
    if (!ip || ip.trim().length === 0) {
      return null;
    }
    const secret = this.configService.getOrThrow<string>('PRIVACY_HMAC_SECRET');
    return crypto
      .createHmac('sha256', secret)
      .update(ip.trim())
      .digest('hex')
      .slice(0, 32);
  }

  async record(event: SecurityAuditEventInput): Promise<void> {
    await this.db.insert(securityAuditLogs).values({
      actorUserId: event.actorUserId ?? null,
      actorRole: event.actorRole ?? null,
      eventType: event.eventType,
      targetType: event.targetType ?? null,
      targetId: event.targetId ?? null,
      outcome: event.outcome,
      ipHash: this.hashIp(event.ip),
      metadataJson: event.metadata ?? {},
    });
  }
}
