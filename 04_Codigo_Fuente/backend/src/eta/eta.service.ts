import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, sql } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { buses, routes, routeStops, stops, trips } from '../db/schema';
import { location } from '../fleet/spatial';

const emaAlpha = 0.4;
const minimumSpeed = 3;
const maximumSpeed = 18;
const arrivalTolerance = 0.005;

@Injectable()
export class EtaService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly config: ConfigService,
  ) {}

  async forStop(stopId: string, routeId?: string) {
    const serverTime = new Date();
    const staleMs =
      this.config.get<number>('TELEMETRY_STALE_SECONDS', 120) * 1000;
    const recentSince = new Date(serverTime.getTime() - 90000).toISOString();
    return this.db.transaction(
      async (tx) => {
        const [stop] = await tx
          .select({
            id: stops.id,
            code: stops.code,
            name: stops.name,
            location: location(stops.locationGeom),
          })
          .from(stops)
          .where(and(eq(stops.id, stopId), eq(stops.isActive, true)));
        if (!stop) throw new NotFoundException('Parada activa no encontrada');

        const rows = await tx
          .select({
            tripId: trips.id,
            busId: buses.id,
            busCode: buses.code,
            routeId: routes.id,
            routeCode: routes.code,
            routeName: routes.name,
            distanceMeters: sql<number>`greatest(0,
          (${routeStops.lineFraction} - coalesce(${trips.lastRouteFraction}, 0)) * ${routes.lengthMeters})`,
            lastPositionAt: trips.lastPositionAt,
            speeds: sql<number[] | null>`(
          SELECT array_agg(sample.speed_mps ORDER BY sample.recorded_at)
          FROM (
            SELECT p.speed_mps, p.recorded_at FROM bus_positions p
            WHERE p.trip_id = ${trips.id} AND p.speed_mps IS NOT NULL
              AND p.recorded_at >= ${recentSince}::timestamptz
            ORDER BY p.recorded_at DESC LIMIT 5
          ) sample
        )`,
            startedAt: trips.startedAt,
            schedule: routeStops.estimatedOffsetSeconds,
            offRoute: trips.lastOffRoute,
          })
          .from(routeStops)
          .innerJoin(routes, eq(routes.id, routeStops.routeId))
          .innerJoin(
            trips,
            and(eq(trips.routeId, routes.id), eq(trips.status, 'EN_CURSO')),
          )
          .innerJoin(buses, eq(buses.id, trips.busId))
          .where(
            and(
              eq(routeStops.stopId, stopId),
              routeId ? eq(routes.id, routeId) : undefined,
              sql`coalesce(${trips.lastRouteFraction}, 0) <= ${routeStops.lineFraction} + ${arrivalTolerance}`,
            ),
          );

        const arrivals = rows
          .flatMap((row) => {
            const {
              startedAt,
              schedule,
              lastPositionAt,
              speeds,
              offRoute,
              ...arrival
            } = row;
            const fresh =
              lastPositionAt !== null &&
              serverTime.getTime() - lastPositionAt.getTime() <= staleMs;
            const speed =
              fresh && speeds?.length
                ? Math.min(
                    maximumSpeed,
                    Math.max(
                      minimumSpeed,
                      speeds.reduce(
                        (ema, sample) =>
                          emaAlpha * sample + (1 - emaAlpha) * ema,
                      ),
                    ),
                  )
                : undefined;
            const canEstimate = !offRoute && speed !== undefined;
            const scheduledSeconds =
              (startedAt.getTime() - serverTime.getTime()) / 1000 + schedule;
            if (!fresh && scheduledSeconds < -1) return [];
            const etaSeconds = Math.max(
              0,
              Math.ceil(
                canEstimate ? arrival.distanceMeters / speed : scheduledSeconds,
              ),
            );
            return [
              {
                ...arrival,
                etaSeconds,
                estimatedArrivalAt: new Date(
                  serverTime.getTime() + etaSeconds * 1000,
                ),
                calculationMethod: canEstimate
                  ? 'POSTGIS_EMA'
                  : fresh && offRoute
                    ? 'DEGRADED_OFF_ROUTE'
                    : 'SCHEDULE_FALLBACK',
                lastPositionAt,
              },
            ];
          })
          .sort(
            (a, b) =>
              a.etaSeconds - b.etaSeconds || a.busCode.localeCompare(b.busCode),
          );

        const included = new Set<string>();
        return {
          serverTime,
          stop,
          arrivals: arrivals.filter(({ tripId }) => {
            if (included.has(tripId)) return false;
            included.add(tripId);
            return true;
          }),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }
}
