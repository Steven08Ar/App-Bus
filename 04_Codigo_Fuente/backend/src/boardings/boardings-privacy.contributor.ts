import { Inject, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, desc, eq, gte, isNotNull, lt, or } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { boardings, buses, routes, stops, users } from '../db/schema';
import type {
  DrizzleTx,
  PrivacyContributor,
} from '../privacy-registry/privacy-contributor';
import { retentionCutoff } from '../trips/operational-query.dto';

@Injectable()
export class BoardingsPrivacyContributor implements PrivacyContributor {
  readonly key = 'boardings';

  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly config: ConfigService,
  ) {}

  exportUserData(userId: string) {
    return this.db
      .select({
        boardingId: boardings.id,
        routeCode: routes.code,
        routeName: routes.name,
        busCode: buses.code,
        stopCode: stops.code,
        stopName: stops.name,
        wasOffline: boardings.wasOffline,
        scannedAt: boardings.scannedAt,
        syncedAt: boardings.syncedAt,
      })
      .from(boardings)
      .innerJoin(routes, eq(routes.id, boardings.routeId))
      .innerJoin(buses, eq(buses.id, boardings.busId))
      .leftJoin(stops, eq(stops.id, boardings.stopId))
      .where(
        and(
          eq(boardings.passengerUserId, userId),
          gte(boardings.scannedAt, this.cutoff(new Date())),
        ),
      )
      .orderBy(desc(boardings.scannedAt), desc(boardings.id));
  }

  async anonymizeUser(userId: string, tx: DrizzleTx): Promise<void> {
    await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, userId))
      .for('no key update');
    await tx
      .update(boardings)
      .set({ passengerUserId: null })
      .where(eq(boardings.passengerUserId, userId));
    await tx
      .update(boardings)
      .set({ operatorUserId: null })
      .where(eq(boardings.operatorUserId, userId));
  }

  async purgeExpired(now: Date): Promise<number> {
    // Conservar la barrera anti-repetición sin conservar los vínculos personales.
    const result = await this.db
      .update(boardings)
      .set({ passengerUserId: null, operatorUserId: null })
      .where(
        and(
          lt(boardings.scannedAt, this.cutoff(now)),
          or(
            isNotNull(boardings.passengerUserId),
            isNotNull(boardings.operatorUserId),
          ),
        ),
      );
    return result.rowCount ?? 0;
  }

  private cutoff(now: Date): Date {
    return retentionCutoff(
      now,
      this.config.getOrThrow<number>('RETENTION_BOARDINGS_DAYS'),
    );
  }
}
