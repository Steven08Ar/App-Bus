import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gte } from 'drizzle-orm';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { boardings, buses, routes, stops } from '../db/schema';
import { offset, paginated } from '../fleet/fleet-db';
import { dateRange, retentionCutoff } from '../trips/operational-query.dto';
import type { AdminBoardingsQuery } from './boardings.dto';

@Injectable()
export class AdminBoardingsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly config: ConfigService,
    private readonly audit: SecurityAuditService,
  ) {}

  async list(query: AdminBoardingsQuery, user: AuthenticatedUser) {
    const cutoff = retentionCutoff(
      new Date(),
      this.config.getOrThrow<number>('RETENTION_BOARDINGS_DAYS'),
    );
    const where = and(
      gte(boardings.scannedAt, cutoff),
      ...dateRange(boardings.scannedAt, query.from, query.to),
      query.tripId ? eq(boardings.tripId, query.tripId) : undefined,
      query.routeId ? eq(boardings.routeId, query.routeId) : undefined,
      query.busId ? eq(boardings.busId, query.busId) : undefined,
    );
    const result = await this.db.transaction(
      async (tx) => {
        const items = await tx
          .select({
            id: boardings.id,
            tripId: boardings.tripId,
            busCode: buses.code,
            routeCode: routes.code,
            passengerUserId: boardings.passengerUserId,
            operatorUserId: boardings.operatorUserId,
            stopCode: stops.code,
            wasOffline: boardings.wasOffline,
            scannedAt: boardings.scannedAt,
            syncedAt: boardings.syncedAt,
          })
          .from(boardings)
          .innerJoin(buses, eq(buses.id, boardings.busId))
          .innerJoin(routes, eq(routes.id, boardings.routeId))
          .leftJoin(stops, eq(stops.id, boardings.stopId))
          .where(where)
          .orderBy(desc(boardings.scannedAt), desc(boardings.id))
          .limit(query.limit)
          .offset(offset(query));
        return paginated(items, await tx.$count(boardings, where), query);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    await this.audit.record({
      actorUserId: user.userId,
      actorRole: user.role,
      eventType: 'ADMIN_BOARDINGS_READ',
      targetType: 'boarding',
      outcome: 'SUCCESS',
    });
    return result;
  }
}
