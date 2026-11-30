import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, isNotNull, or, sql, type SQL } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { buses, busPositions, routes, trips, users } from '../db/schema';
import type { Transaction } from '../fleet/fleet-db';
import {
  location,
  nullableLocation,
  OperatingArea,
  point,
  type Location,
} from '../fleet/spatial';
import { RouteEvents } from '../trips/route-events.service';
import type { PositionDto } from './telemetry.dto';

const maxSpeed = 40;
const maxAccuracy = 150;
const offRouteMeters = 120;
const storedPosition = {
  snappedPosition: location(busPositions.snappedGeom),
  routeProgress: busPositions.routeFraction,
  offRoute: busPositions.offRoute,
  serverReceivedAt: busPositions.receivedAt,
};
const ingestionTrip = {
  id: trips.id,
  busId: trips.busId,
  routeId: trips.routeId,
  operatorUserId: trips.operatorUserId,
  status: trips.status,
  startedAt: trips.startedAt,
  lastPositionAt: trips.lastPositionAt,
};
type IngestionTrip = Pick<
  typeof trips.$inferSelect,
  keyof typeof ingestionTrip
>;
interface LiveUpdate {
  tripId: string;
  busId: string;
  routeId: string;
  position: Location;
  snappedPosition: Location;
  routeProgress: number;
  speedMps: number | null;
  headingDeg: number | null;
  offRoute: boolean;
  lastPositionAt: Date;
}

@Injectable()
export class TelemetryService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly config: ConfigService,
    private readonly area: OperatingArea,
    private readonly events: RouteEvents,
  ) {}

  async addOne(tripId: string, operatorId: string, position: PositionDto) {
    const { ack, update, busCode } = await this.db.transaction(async (tx) => {
      const { trip, busCode } = await this.lockTrip(tx, tripId, operatorId);
      return { ...(await this.store(tx, trip, position, new Date())), busCode };
    });
    if (update) this.publish(busCode, update);
    return ack;
  }

  async addBatch(tripId: string, operatorId: string, positions: PositionDto[]) {
    const sorted = positions
      .map((position, index) => ({ position, index }))
      .sort((a, b) =>
        a.position.recordedAt.localeCompare(b.position.recordedAt),
      );
    const { summary, latest, busCode } = await this.db.transaction(
      async (tx) => {
        const { trip, busCode } = await this.lockTrip(tx, tripId, operatorId);
        const receivedAt = new Date();
        const summary = {
          tripId: trip.id,
          acceptedCount: 0,
          duplicateCount: 0,
          rejectedCount: 0,
          errors: [] as {
            index: number;
            clientPointId: string | null;
            message: string;
          }[],
        };
        let latest: LiveUpdate | undefined;
        for (const { position, index } of sorted) {
          try {
            const { ack, update } = await this.store(
              tx,
              trip,
              position,
              receivedAt,
            );
            if (ack.duplicate) summary.duplicateCount++;
            else summary.acceptedCount++;
            if (update) latest = update;
          } catch (error) {
            if (!(error instanceof UnprocessableEntityException)) throw error;
            summary.rejectedCount++;
            summary.errors.push({
              index,
              clientPointId: position.clientPointId ?? null,
              message: error.message,
            });
          }
        }
        return { summary, latest, busCode };
      },
    );
    if (latest) this.publish(busCode, latest);
    return summary;
  }

  async live(routeId?: string) {
    const serverTime = new Date();
    const rows = await this.db
      .select({
        tripId: trips.id,
        busId: buses.id,
        busCode: buses.code,
        plate: buses.plate,
        routeId: routes.id,
        routeCode: routes.code,
        routeName: routes.name,
        position: nullableLocation(trips.lastPositionGeom),
        snappedPosition: nullableLocation(trips.lastSnappedGeom),
        routeProgress: trips.lastRouteFraction,
        speedMps: trips.lastSpeedMps,
        headingDeg: trips.lastHeadingDeg,
        offRoute: trips.lastOffRoute,
        lastPositionAt: trips.lastPositionAt,
      })
      .from(trips)
      .innerJoin(buses, eq(buses.id, trips.busId))
      .innerJoin(routes, eq(routes.id, trips.routeId))
      .where(
        and(
          eq(trips.status, 'EN_CURSO'),
          isNotNull(trips.lastPositionAt),
          routeId ? eq(trips.routeId, routeId) : undefined,
        ),
      )
      .orderBy(buses.code);
    return {
      serverTime,
      items: rows.map((row) => ({
        ...row,
        stale:
          !row.lastPositionAt ||
          serverTime.getTime() - row.lastPositionAt.getTime() >
            this.staleSeconds() * 1000,
      })),
    };
  }

  staleSeconds(): number {
    return this.config.get<number>('TELEMETRY_STALE_SECONDS', 120);
  }

  private async lockTrip(tx: Transaction, id: string, operatorId: string) {
    const [operator] = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, operatorId),
          eq(users.isActive, true),
          eq(users.role, 'BUS'),
        ),
      )
      .for('share');
    if (!operator) throw new ForbiddenException('Operador no habilitado');
    // Mantiene el mismo orden de bloqueo que una edición del trazado.
    const [route] = await tx
      .select({ routeId: routes.id })
      .from(trips)
      .innerJoin(routes, eq(routes.id, trips.routeId))
      .where(eq(trips.id, id))
      .for('share', { of: routes });
    if (!route) throw new NotFoundException('Viaje no encontrado');
    const [trip] = await tx
      .select(ingestionTrip)
      .from(trips)
      .where(eq(trips.id, id))
      .for('update');
    if (!trip) throw new NotFoundException('Viaje no encontrado');
    if (trip.operatorUserId !== operatorId)
      throw new ForbiddenException('El viaje pertenece a otro operador');
    if (trip.status !== 'EN_CURSO')
      throw new ConflictException('El viaje ya está cerrado');
    const [bus] = await tx
      .select({ code: buses.code })
      .from(buses)
      .where(eq(buses.id, trip.busId));
    return { trip, busCode: bus.code };
  }

  private async store(
    tx: Transaction,
    trip: IngestionTrip,
    dto: PositionDto,
    receivedAt: Date,
  ) {
    const recordedAt = new Date(dto.recordedAt);
    const [existing] = await tx
      .select(storedPosition)
      .from(busPositions)
      .where(
        and(
          eq(busPositions.tripId, trip.id),
          or(
            dto.clientPointId
              ? eq(busPositions.clientPointId, dto.clientPointId)
              : undefined,
            eq(busPositions.recordedAt, recordedAt),
          ),
        ),
      )
      .orderBy(
        sql`${busPositions.clientPointId} IS NOT DISTINCT FROM ${dto.clientPointId ?? null} DESC`,
      )
      .limit(1);
    if (existing)
      return {
        ack: { ...existing, accepted: true, duplicate: true, tripId: trip.id },
      };

    this.area.assert(dto);
    if ((dto.accuracyMeters ?? 0) > maxAccuracy) {
      throw new UnprocessableEntityException(
        'Precisión insuficiente para registrar la posición',
      );
    }
    if (
      recordedAt.getTime() < trip.startedAt.getTime() - 60000 ||
      recordedAt.getTime() > receivedAt.getTime() + 60000
    ) {
      throw new UnprocessableEntityException(
        'Hora de captura fuera del intervalo permitido',
      );
    }

    const gps = point(dto);
    const impliedSpeed = await this.checkNeighbors(
      tx,
      trip.id,
      recordedAt,
      gps,
    );
    const speedMps = dto.speedMps ?? impliedSpeed;
    const headingDeg = dto.headingDeg === 360 ? 0 : (dto.headingDeg ?? null);
    const snappedGeom = sql`(SELECT ST_ClosestPoint(path_geom, ${gps}) FROM routes WHERE id = ${trip.routeId})`;
    const [stored] = await tx
      .insert(busPositions)
      .values({
        tripId: trip.id,
        busId: trip.busId,
        routeId: trip.routeId,
        clientPointId: dto.clientPointId,
        locationGeom: gps,
        snappedGeom,
        routeFraction: sql`(SELECT ST_LineLocatePoint(path_geom, ${gps}) FROM routes WHERE id = ${trip.routeId})`,
        offRoute: sql`(SELECT ST_Distance(path_geom::geography, ${gps}::geography) > ${offRouteMeters} FROM routes WHERE id = ${trip.routeId})`,
        speedMps,
        headingDeg,
        accuracyMeters: dto.accuracyMeters,
        source: dto.source ?? 'PHONE',
        recordedAt,
        receivedAt,
      })
      .returning(storedPosition);
    const ack = {
      ...stored,
      accepted: true,
      duplicate: false,
      tripId: trip.id,
    };
    if (trip.lastPositionAt && trip.lastPositionAt >= recordedAt)
      return { ack };

    await tx
      .update(trips)
      .set({
        lastPositionGeom: gps,
        lastSnappedGeom: point(stored.snappedPosition),
        lastRouteFraction: stored.routeProgress,
        lastSpeedMps: speedMps,
        lastHeadingDeg: headingDeg,
        lastPositionAt: recordedAt,
        lastOffRoute: stored.offRoute,
        updatedAt: receivedAt,
      })
      .where(eq(trips.id, trip.id));
    trip.lastPositionAt = recordedAt;
    const update: LiveUpdate = {
      tripId: trip.id,
      busId: trip.busId,
      routeId: trip.routeId,
      position: { lat: dto.lat, lng: dto.lng },
      snappedPosition: stored.snappedPosition,
      routeProgress: stored.routeProgress,
      speedMps,
      headingDeg,
      offRoute: stored.offRoute,
      lastPositionAt: recordedAt,
    };
    return { ack, update };
  }

  private async checkNeighbors(
    tx: Transaction,
    tripId: string,
    recordedAt: Date,
    gps: SQL,
  ) {
    const time = recordedAt.toISOString();
    const { rows } = await tx.execute<{
      preceding: boolean;
      speed: number;
    }>(sql`
      SELECT recorded_at < ${time}::timestamptz AS preceding,
        ST_Distance(location_geom::geography, ${gps}::geography)
        / abs(extract(epoch FROM (recorded_at - ${time}::timestamptz))) AS speed
      FROM (
        (SELECT recorded_at, location_geom FROM bus_positions
          WHERE trip_id = ${tripId} AND recorded_at < ${time}::timestamptz ORDER BY recorded_at DESC LIMIT 1)
        UNION ALL
        (SELECT recorded_at, location_geom FROM bus_positions
          WHERE trip_id = ${tripId} AND recorded_at > ${time}::timestamptz ORDER BY recorded_at LIMIT 1)
      ) neighbors
    `);
    if (rows.some(({ speed }) => speed > maxSpeed)) {
      throw new UnprocessableEntityException(
        'Desplazamiento incompatible con la velocidad máxima',
      );
    }
    return rows.find(({ preceding }) => preceding)?.speed ?? null;
  }

  private publish(busCode: string, update: LiveUpdate) {
    this.events.publish(update.routeId, 'bus.position.updated', {
      ...update,
      busCode,
    });
  }
}
