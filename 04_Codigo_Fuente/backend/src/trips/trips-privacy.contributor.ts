import { ConflictException, Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gte, isNotNull, lt, ne, or } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { busPositions, buses, routes, trips, users } from '../db/schema';
import type {
  DrizzleTx,
  PrivacyContributor,
} from '../privacy-registry/privacy-contributor';
import { retentionCutoff } from './operational-query.dto';

@Injectable()
export class TripsPrivacyContributor implements PrivacyContributor {
  readonly key = 'trips';

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly config: ConfigService,
  ) {}

  exportUserData(userId: string) {
    return this.db.transaction(
      async (tx) => {
        const assignedBuses = await tx
          .select({
            busId: buses.id,
            code: buses.code,
            plate: buses.plate,
            isActive: buses.isActive,
          })
          .from(buses)
          .where(eq(buses.assignedOperatorUserId, userId))
          .orderBy(buses.code);
        const operatedTrips = await tx
          .select({
            tripId: trips.id,
            busCode: buses.code,
            plate: buses.plate,
            routeCode: routes.code,
            routeName: routes.name,
            status: trips.status,
            startedAt: trips.startedAt,
            endedAt: trips.endedAt,
          })
          .from(trips)
          .innerJoin(buses, eq(buses.id, trips.busId))
          .innerJoin(routes, eq(routes.id, trips.routeId))
          .where(
            and(
              eq(trips.operatorUserId, userId),
              or(
                eq(trips.status, 'EN_CURSO'),
                gte(trips.endedAt, this.operatorCutoff(new Date())),
              ),
            ),
          )
          .orderBy(desc(trips.startedAt), desc(trips.id));
        return { assignedBuses, operatedTrips };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async anonymizeUser(userId: string, tx: DrizzleTx): Promise<void> {
    // El inicio de viaje bloquea primero la fila del operador.
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for('no key update');
    if (
      await tx.$count(
        trips,
        and(eq(trips.operatorUserId, userId), eq(trips.status, 'EN_CURSO')),
      )
    ) {
      throw new ConflictException('El operador tiene un viaje en curso');
    }
    await tx
      .update(trips)
      .set({ operatorUserId: null })
      .where(
        and(eq(trips.operatorUserId, userId), ne(trips.status, 'EN_CURSO')),
      );
    await tx
      .update(buses)
      .set({ assignedOperatorUserId: null })
      .where(eq(buses.assignedOperatorUserId, userId));
  }

  purgeExpired(now: Date): Promise<number> {
    const pointCutoff = retentionCutoff(
      now,
      this.config.getOrThrow<number>('RETENTION_BUS_POSITIONS_DAYS'),
    );
    return this.db.transaction(async (tx) => {
      const removed = await tx
        .delete(busPositions)
        .where(lt(busPositions.receivedAt, pointCutoff));
      const anonymized = await tx
        .update(trips)
        .set({
          operatorUserId: null,
          lastPositionGeom: null,
          lastSnappedGeom: null,
        })
        .where(
          and(
            ne(trips.status, 'EN_CURSO'),
            lt(trips.endedAt, this.operatorCutoff(now)),
            or(
              isNotNull(trips.operatorUserId),
              isNotNull(trips.lastPositionGeom),
              isNotNull(trips.lastSnappedGeom),
            ),
          ),
        );
      return (removed.rowCount ?? 0) + (anonymized.rowCount ?? 0);
    });
  }

  operatorCutoff(now: Date): Date {
    return retentionCutoff(
      now,
      this.config.getOrThrow<number>('RETENTION_TRIP_OPERATOR_DAYS'),
    );
  }
}
