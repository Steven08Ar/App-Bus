import {
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { and, eq, isNull, notExists, or, sql } from 'drizzle-orm';
import type { Role } from '../auth/auth.types';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import {
  buses,
  routes,
  trips,
  users,
  userConsents,
  type EndStatus,
} from '../db/schema';
import { rejectDuplicate } from '../fleet/fleet-db';
import { RouteEvents } from './route-events.service';
import type { StartTripDto } from './trips.dto';

const tripOverview = {
  id: trips.id,
  busId: buses.id,
  busCode: buses.code,
  plate: buses.plate,
  routeId: routes.id,
  routeCode: routes.code,
  status: trips.status,
  startedAt: trips.startedAt,
};

@Injectable()
export class TripsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly config: ConfigService,
    private readonly events: RouteEvents,
  ) {}

  async active(actor: { userId: string; role: Role }) {
    const active = await this.db
      .select(tripOverview)
      .from(trips)
      .innerJoin(buses, eq(buses.id, trips.busId))
      .innerJoin(routes, eq(routes.id, trips.routeId))
      .where(
        and(
          eq(trips.status, 'EN_CURSO'),
          actor.role === 'BUS'
            ? eq(trips.operatorUserId, actor.userId)
            : undefined,
        ),
      )
      .orderBy(trips.startedAt);
    if (actor.role === 'ADMIN') return { items: active };

    const availableBuses = await this.db
      .select({
        id: buses.id,
        code: buses.code,
        plate: buses.plate,
        capacity: buses.capacity,
      })
      .from(buses)
      .where(
        and(
          eq(buses.isActive, true),
          or(
            isNull(buses.assignedOperatorUserId),
            eq(buses.assignedOperatorUserId, actor.userId),
          ),
          notExists(
            this.db
              .select({ id: trips.id })
              .from(trips)
              .where(
                and(eq(trips.busId, buses.id), eq(trips.status, 'EN_CURSO')),
              ),
          ),
        ),
      )
      .orderBy(buses.code);
    const availableRoutes = await this.db
      .select({ id: routes.id, code: routes.code, name: routes.name })
      .from(routes)
      .where(eq(routes.isActive, true))
      .orderBy(routes.code);
    return { activeTrip: active[0] ?? null, availableBuses, availableRoutes };
  }

  async start(operatorId: string, { busId, routeId }: StartTripDto) {
    const version =
      this.config.get<string>('BUS_LOCATION_CONSENT_VERSION') ||
      this.config.getOrThrow<string>('PRIVACY_POLICY_VERSION');
    const { trip, busCode } = await rejectDuplicate(
      () =>
        this.db.transaction(async (tx) => {
          const [operator] = await tx
            .select({ id: users.id })
            .from(users)
            .where(
              and(
                eq(users.id, operatorId),
                eq(users.role, 'BUS'),
                eq(users.isActive, true),
              ),
            )
            .for('no key update');
          if (!operator) throw new ForbiddenException('Operador no habilitado');
          const [consent] = await tx
            .select({ id: userConsents.id })
            .from(userConsents)
            .where(
              and(
                eq(userConsents.userId, operatorId),
                eq(userConsents.consentType, 'BUS_LOCATION'),
                eq(userConsents.version, version),
                isNull(userConsents.revokedAt),
              ),
            )
            .for('share');
          if (!consent)
            throw new ForbiddenException(
              'Se requiere consentimiento vigente BUS_LOCATION',
            );

          const [bus] = await tx
            .select()
            .from(buses)
            .where(eq(buses.id, busId))
            .for('no key update');
          if (!bus?.isActive)
            throw new NotFoundException('Bus activo no encontrado');
          if (
            bus.assignedOperatorUserId &&
            bus.assignedOperatorUserId !== operatorId
          ) {
            throw new ForbiddenException(
              'El bus está asignado a otro operador',
            );
          }
          const [route] = await tx
            .select({ id: routes.id, isActive: routes.isActive })
            .from(routes)
            .where(eq(routes.id, routeId))
            .for('share');
          if (!route?.isActive)
            throw new NotFoundException('Ruta activa no encontrada');
          const [trip] = await tx
            .insert(trips)
            .values({ busId, routeId, operatorUserId: operatorId })
            .returning({
              id: trips.id,
              busId: trips.busId,
              routeId: trips.routeId,
              operatorUserId: trips.operatorUserId,
              status: trips.status,
              startedAt: trips.startedAt,
              endedAt: trips.endedAt,
            });
          return { trip, busCode: bus.code };
        }),
      'El bus o el operador ya tiene un viaje en curso',
    );
    this.events.publish(trip.routeId, 'trip.started', {
      tripId: trip.id,
      busId: trip.busId,
      busCode,
      routeId: trip.routeId,
      startedAt: trip.startedAt,
    });
    return trip;
  }

  async end(
    id: string,
    actor: { userId: string; role: Role },
    status: EndStatus,
  ) {
    const trip = await this.db.transaction(async (tx) => {
      const [trip] = await tx
        .select({ operatorUserId: trips.operatorUserId, status: trips.status })
        .from(trips)
        .where(eq(trips.id, id))
        .for('update');
      if (!trip) throw new NotFoundException('Viaje no encontrado');
      if (actor.role === 'BUS' && trip.operatorUserId !== actor.userId) {
        throw new ForbiddenException('El viaje pertenece a otro operador');
      }
      if (trip.status !== 'EN_CURSO')
        throw new ConflictException('El viaje ya está cerrado');
      const [ended] = await tx
        .update(trips)
        .set({
          status,
          endedAt: sql`clock_timestamp()`,
          updatedAt: sql`clock_timestamp()`,
        })
        .where(eq(trips.id, id))
        .returning({
          id: trips.id,
          busId: trips.busId,
          routeId: trips.routeId,
          operatorUserId: trips.operatorUserId,
          status: trips.status,
          startedAt: trips.startedAt,
          endedAt: trips.endedAt,
        });
      return ended;
    });
    this.events.publish(trip.routeId, 'trip.ended', {
      tripId: trip.id,
      busId: trip.busId,
      routeId: trip.routeId,
      status: trip.status,
      endedAt: trip.endedAt,
    });
    return trip;
  }

  countActive(routeId: string) {
    return this.db.$count(
      trips,
      and(eq(trips.routeId, routeId), eq(trips.status, 'EN_CURSO')),
    );
  }
}
