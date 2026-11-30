import { Inject, Injectable } from '@nestjs/common';
import { and, desc, eq, sql } from 'drizzle-orm';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { buses, routes, trips } from '../db/schema';
import { offset, paginated } from '../fleet/fleet-db';
import type { AdminTripsQuery } from './admin-trips.controller';
import { dateRange } from './operational-query.dto';
import { TripsPrivacyContributor } from './trips-privacy.contributor';

@Injectable()
export class AdminTripsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly audit: SecurityAuditService,
    private readonly privacy: TripsPrivacyContributor,
  ) {}

  async list(query: AdminTripsQuery, user: AuthenticatedUser) {
    const { from, to, routeId, busId, status } = query;
    const where = and(
      ...dateRange(trips.startedAt, from, to),
      routeId ? eq(trips.routeId, routeId) : undefined,
      busId ? eq(trips.busId, busId) : undefined,
      status ? eq(trips.status, status) : undefined,
    );
    const cutoff = this.privacy.operatorCutoff(new Date()).toISOString();
    const result = await this.db.transaction(
      async (tx) => {
        const items = await tx
          .select({
            id: trips.id,
            busId: trips.busId,
            busCode: buses.code,
            plate: buses.plate,
            routeId: trips.routeId,
            routeCode: routes.code,
            routeName: routes.name,
            operatorUserId: sql<
              string | null
            >`CASE WHEN ${trips.status} = 'EN_CURSO' OR ${trips.endedAt} >= ${cutoff}::timestamptz THEN ${trips.operatorUserId} END`,
            status: trips.status,
            startedAt: trips.startedAt,
            endedAt: trips.endedAt,
            lastRouteFraction: trips.lastRouteFraction,
            lastPositionAt: trips.lastPositionAt,
          })
          .from(trips)
          .innerJoin(buses, eq(buses.id, trips.busId))
          .innerJoin(routes, eq(routes.id, trips.routeId))
          .where(where)
          .orderBy(desc(trips.startedAt), desc(trips.id))
          .limit(query.limit)
          .offset(offset(query));
        return paginated(items, await tx.$count(trips, where), query);
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
    await this.audit.record({
      actorUserId: user.userId,
      actorRole: user.role,
      eventType: 'ADMIN_TRIPS_READ',
      targetType: 'trip',
      outcome: 'SUCCESS',
    });
    return result;
  }
}
