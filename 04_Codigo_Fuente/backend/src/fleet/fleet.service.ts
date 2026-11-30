import {
  BadRequestException,
  ConflictException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { and, eq, inArray, or, sql } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { buses, routes, routeStops, stops, trips, users } from '../db/schema';
import {
  CatalogQuery,
  CreateBusDto,
  CreateRouteDto,
  CreateStopDto,
  LineStringDto,
  PageQuery,
  ReplaceRouteStopsDto,
  StopsQuery,
  UpdateBusDto,
  UpdateRouteDto,
  UpdateStopDto,
} from './fleet.dto';
import {
  offset,
  paginated,
  rejectDuplicate,
  search,
  type Transaction,
} from './fleet-db';
import { location, OperatingArea, point } from './spatial';

const routeFields = {
  id: routes.id,
  code: routes.code,
  name: routes.name,
  description: routes.description,
  colorHex: routes.colorHex,
  lengthMeters: routes.lengthMeters,
  isActive: routes.isActive,
};
export const stopFields = {
  id: stops.id,
  code: stops.code,
  name: stops.name,
  addressHint: stops.addressHint,
  location: location(stops.locationGeom),
  isActive: stops.isActive,
};
const geometryField = sql<LineStringDto>`ST_AsGeoJSON(${routes.pathGeom}, 15)::jsonb`;
const routeStopFields = {
  stopId: stops.id,
  sequence: routeStops.sequence,
  code: stops.code,
  name: stops.name,
  addressHint: stops.addressHint,
  location: location(stops.locationGeom),
  lineFraction: routeStops.lineFraction,
  distanceFromStartMeters: routeStops.distanceFromStartMeters,
  estimatedOffsetSeconds: routeStops.estimatedOffsetSeconds,
};

@Injectable()
export class FleetService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly area: OperatingArea,
  ) {}

  async listBuses(query: CatalogQuery) {
    const { isActive, q } = query;
    const where = and(
      isActive === undefined ? undefined : eq(buses.isActive, isActive),
      q ? or(search(buses.code, q), search(buses.plate, q)) : undefined,
    );
    const items = await this.db
      .select()
      .from(buses)
      .where(where)
      .orderBy(buses.code)
      .limit(query.limit)
      .offset(offset(query));
    return paginated(items, await this.db.$count(buses, where), query);
  }

  async getBus(id: string) {
    const [bus] = await this.db.select().from(buses).where(eq(buses.id, id));
    if (!bus) throw new NotFoundException('Bus no encontrado');
    return bus;
  }

  async createBus(dto: CreateBusDto) {
    return rejectDuplicate(
      () =>
        this.db.transaction(async (tx) => {
          await this.validateOperator(tx, dto.assignedOperatorUserId);
          const [bus] = await tx
            .insert(buses)
            .values({ ...dto, plate: dto.plate.toUpperCase() })
            .returning();
          return bus;
        }),
      'Código o placa del bus duplicado',
    );
  }

  async updateBus(id: string, dto: UpdateBusDto) {
    return rejectDuplicate(
      () =>
        this.db.transaction(async (tx) => {
          await this.validateOperator(tx, dto.assignedOperatorUserId);
          await this.lockBus(tx, id);
          if (dto.isActive === false) await this.ensureNoOpenTrip(tx, id);
          const [bus] = await tx
            .update(buses)
            .set({
              ...dto,
              plate: dto.plate?.toUpperCase(),
              updatedAt: new Date(),
            })
            .where(eq(buses.id, id))
            .returning();
          return bus;
        }),
      'Código o placa del bus duplicado',
    );
  }

  async removeBus(id: string) {
    await this.db.transaction(async (tx) => {
      await this.lockBus(tx, id);
      await this.ensureNoOpenTrip(tx, id);
      if (await tx.$count(trips, eq(trips.busId, id))) {
        await tx
          .update(buses)
          .set({ isActive: false, updatedAt: new Date() })
          .where(eq(buses.id, id));
      } else {
        await tx.delete(buses).where(eq(buses.id, id));
      }
    });
  }

  async listRoutes(query: PageQuery, includeInactive: boolean) {
    const where = includeInactive ? undefined : eq(routes.isActive, true);
    const items = await this.db
      .select({
        ...routeFields,
        stopsCount: sql<number>`(SELECT count(*)::integer FROM route_stops rs
        JOIN stops s ON s.id = rs.stop_id WHERE rs.route_id = routes.id
        AND (${includeInactive} OR s.is_active))`,
      })
      .from(routes)
      .where(where)
      .orderBy(routes.code)
      .limit(query.limit)
      .offset(offset(query));
    return paginated(items, await this.db.$count(routes, where), query);
  }

  async getRoute(id: string, includeInactive: boolean) {
    return this.db.transaction(
      async (tx) => {
        const [route] = await tx
          .select({ ...routeFields, geometry: geometryField })
          .from(routes)
          .where(
            and(
              eq(routes.id, id),
              includeInactive ? undefined : eq(routes.isActive, true),
            ),
          );
        if (!route) throw new NotFoundException('Ruta no encontrada');
        return {
          ...route,
          stops: await this.listRouteStops(tx, id, includeInactive),
        };
      },
      { isolationLevel: 'repeatable read', accessMode: 'read only' },
    );
  }

  async listStops(query: StopsQuery | CatalogQuery, admin = false) {
    const lat = 'lat' in query ? query.lat : undefined;
    const lng = 'lng' in query ? query.lng : undefined;
    if ((lat === undefined) !== (lng === undefined)) {
      throw new BadRequestException('lat y lng deben enviarse juntos');
    }
    const reference =
      lat !== undefined && lng !== undefined ? point({ lat, lng }) : undefined;
    if (reference) this.area.assert({ lat: lat!, lng: lng! });
    const isActive = admin ? (query as CatalogQuery).isActive : true;
    const distanceMeters = reference
      ? sql<number>`ST_Distance(${stops.locationGeom}::geography, ${reference}::geography)`
      : sql<null>`NULL`;
    const where = and(
      isActive === undefined ? undefined : eq(stops.isActive, isActive),
      query.q
        ? or(search(stops.code, query.q), search(stops.name, query.q))
        : undefined,
      reference && 'radiusMeters' in query
        ? sql`ST_DWithin(${stops.locationGeom}::geography, ${reference}::geography, ${query.radiusMeters})`
        : undefined,
    );
    try {
      const items = await this.db
        .select({ ...stopFields, distanceMeters })
        .from(stops)
        .where(where)
        .orderBy(...(reference ? [distanceMeters, stops.code] : [stops.code]))
        .limit(query.limit)
        .offset(offset(query));
      return paginated(items, await this.db.$count(stops, where), query);
    } catch (error) {
      if (!reference) throw error;
      // Algunas excepciones del controlador SQL incluyen los parámetros.
      throw new ServiceUnavailableException(
        'No se pudo consultar las paradas cercanas',
      );
    }
  }

  async createStop(dto: CreateStopDto) {
    const { location: coordinates, ...stop } = dto;
    this.area.assert(coordinates);
    return rejectDuplicate(async () => {
      const [result] = await this.db
        .insert(stops)
        .values({ ...stop, locationGeom: point(coordinates) })
        .returning(stopFields);
      return result;
    }, 'Código de parada duplicado');
  }

  async updateStop(id: string, dto: UpdateStopDto) {
    const { location: coordinates, ...stop } = dto;
    if (coordinates) this.area.assert(coordinates);
    return rejectDuplicate(
      () =>
        this.db.transaction(async (tx) => {
          await this.lockCatalog(tx);
          const [result] = await tx
            .update(stops)
            .set({
              ...stop,
              locationGeom: coordinates ? point(coordinates) : undefined,
              updatedAt: new Date(),
            })
            .where(eq(stops.id, id))
            .returning(stopFields);
          if (!result) throw new NotFoundException('Parada no encontrada');
          if (coordinates) {
            await this.refreshStopProjections(tx, sql`rs.stop_id = ${id}`);
            const affected = await tx
              .selectDistinct({ routeId: routeStops.routeId })
              .from(routeStops)
              .where(eq(routeStops.stopId, id));
            for (const { routeId } of affected)
              await this.assertStopOrder(tx, routeId);
          }
          return result;
        }),
      'Código de parada duplicado',
    );
  }

  async createRoute(dto: CreateRouteDto) {
    const { geometry, ...route } = dto;
    return rejectDuplicate(
      () =>
        this.db.transaction(async (tx) => {
          const { pathGeom, lengthMeters } = await this.prepareGeometry(
            tx,
            geometry,
          );
          const [result] = await tx
            .insert(routes)
            .values({ ...route, pathGeom, lengthMeters })
            .returning({ ...routeFields, geometry: geometryField });
          return { ...result, stops: [] };
        }),
      'Código de ruta duplicado',
    );
  }

  async updateRoute(id: string, dto: UpdateRouteDto) {
    const { geometry, ...route } = dto;
    return rejectDuplicate(
      () =>
        this.db.transaction(async (tx) => {
          await this.lockCatalog(tx);
          const spatial = geometry
            ? await this.prepareGeometry(tx, geometry)
            : undefined;
          const [result] = await tx
            .update(routes)
            .set({ ...route, ...spatial, updatedAt: new Date() })
            .where(eq(routes.id, id))
            .returning({ ...routeFields, geometry: geometryField });
          if (!result) throw new NotFoundException('Ruta no encontrada');
          if (geometry) {
            await this.refreshStopProjections(tx, sql`rs.route_id = ${id}`);
            await this.assertStopOrder(tx, id);
            await tx.execute(sql`
          UPDATE trips t SET
            last_snapped_geom = ST_ClosestPoint(r.path_geom, t.last_position_geom),
            last_route_fraction = ST_LineLocatePoint(r.path_geom, t.last_position_geom),
            last_off_route = ST_Distance(r.path_geom::geography, t.last_position_geom::geography) > 120
          FROM routes r
          WHERE t.route_id = r.id AND r.id = ${id}
            AND t.status = 'EN_CURSO' AND t.last_position_geom IS NOT NULL
        `);
          }
          return { ...result, stops: await this.listRouteStops(tx, id, true) };
        }),
      'Código de ruta duplicado',
    );
  }

  async replaceRouteStops(
    routeId: string,
    { stops: entries }: ReplaceRouteStopsDto,
  ) {
    const sorted = [...entries].sort((a, b) => a.sequence - b.sequence);
    if (sorted.some((entry, index) => entry.sequence !== index + 1)) {
      throw new BadRequestException(
        'Las secuencias deben ser consecutivas desde 1',
      );
    }
    return this.db.transaction(async (tx) => {
      await this.lockCatalog(tx);
      const [route] = await tx
        .select({ id: routes.id, length: routes.lengthMeters })
        .from(routes)
        .where(eq(routes.id, routeId))
        .for('update');
      if (!route) throw new NotFoundException('Ruta no encontrada');
      const ids = [
        ...new Set(sorted.map((entry) => entry.stopId.toLowerCase())),
      ];
      const projected = ids.length
        ? await tx
            .select({
              id: stops.id,
              fraction: sql<number>`ST_LineLocatePoint(${routes.pathGeom}, ${stops.locationGeom})`,
            })
            .from(stops)
            .crossJoin(routes)
            .where(and(eq(routes.id, routeId), inArray(stops.id, ids)))
        : [];
      if (projected.length !== ids.length)
        throw new NotFoundException('Una o más paradas no existen');
      const fractions = new Map(
        projected.map(({ id, fraction }) => [id, fraction]),
      );
      await tx.delete(routeStops).where(eq(routeStops.routeId, routeId));
      if (sorted.length) {
        await tx.insert(routeStops).values(
          sorted.map((entry) => {
            const lineFraction = fractions.get(entry.stopId.toLowerCase())!;
            return {
              ...entry,
              estimatedOffsetSeconds: entry.estimatedOffsetSeconds ?? 0,
              routeId,
              lineFraction,
              distanceFromStartMeters: lineFraction * route.length,
            };
          }),
        );
        await this.assertStopOrder(tx, routeId);
      }
      return this.listRouteStops(tx, routeId, true);
    });
  }

  private listRouteStops(
    tx: Transaction,
    routeId: string,
    includeInactive: boolean,
  ) {
    return tx
      .select(routeStopFields)
      .from(routeStops)
      .innerJoin(stops, eq(stops.id, routeStops.stopId))
      .where(
        and(
          eq(routeStops.routeId, routeId),
          includeInactive ? undefined : eq(stops.isActive, true),
        ),
      )
      .orderBy(routeStops.sequence);
  }

  private async validateOperator(
    tx: Transaction,
    operatorId: string | null | undefined,
  ) {
    if (!operatorId) return;
    const [operator] = await tx
      .select({ role: users.role })
      .from(users)
      .where(eq(users.id, operatorId))
      .for('share');
    if (operator?.role !== 'BUS')
      throw new UnprocessableEntityException(
        'El operador debe tener el rol BUS',
      );
  }

  private async lockBus(tx: Transaction, id: string) {
    const [bus] = await tx
      .select({ id: buses.id })
      .from(buses)
      .where(eq(buses.id, id))
      .for('update');
    if (!bus) throw new NotFoundException('Bus no encontrado');
  }

  private async ensureNoOpenTrip(tx: Transaction, id: string) {
    if (
      await tx.$count(
        trips,
        and(eq(trips.busId, id), eq(trips.status, 'EN_CURSO')),
      )
    ) {
      throw new ConflictException('El bus tiene un viaje en curso');
    }
  }

  private lockCatalog(tx: Transaction) {
    return tx.execute(sql`SELECT pg_advisory_xact_lock(1095782466, 1)`);
  }

  private async prepareGeometry(tx: Transaction, geometry: LineStringDto) {
    if (geometry.coordinates.length < 2) {
      throw new UnprocessableEntityException(
        'El trazado requiere dos vértices distintos',
      );
    }
    for (const vertex of geometry.coordinates) {
      if (
        !Array.isArray(vertex) ||
        vertex.length !== 2 ||
        !vertex.every(Number.isFinite)
      ) {
        throw new BadRequestException(
          'Cada vértice debe ser un par [lng, lat]',
        );
      }
      const [lng, lat] = vertex;
      this.area.assert({ lat, lng });
    }
    const pathGeom = sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify({ type: geometry.type, coordinates: geometry.coordinates })}::text), 4326)`;
    const {
      rows: [measurement],
    } = await tx.execute<{ valid: boolean; length: number }>(sql`
      SELECT ST_IsValid(geom) AS valid, ST_Length(geom::geography) AS length
      FROM (SELECT ${pathGeom} AS geom) line
    `);
    if (!measurement.valid || measurement.length < 10) {
      throw new UnprocessableEntityException(
        'El trazado debe ser válido y medir al menos 10 metros',
      );
    }
    return { pathGeom, lengthMeters: measurement.length };
  }

  private async refreshStopProjections(
    tx: Transaction,
    where: ReturnType<typeof sql>,
  ) {
    await tx.execute(sql`
      UPDATE route_stops rs SET
        line_fraction = ST_LineLocatePoint(r.path_geom, s.location_geom),
        distance_from_start_m = ST_LineLocatePoint(r.path_geom, s.location_geom) * r.length_meters
      FROM routes r, stops s
      WHERE rs.route_id = r.id AND rs.stop_id = s.id AND ${where}
    `);
  }

  private async assertStopOrder(tx: Transaction, routeId: string) {
    const { rows } = await tx.execute(sql`
      SELECT 1 FROM (
        SELECT rs.distance_from_start_m AS distance,
          max(rs.distance_from_start_m) OVER (ORDER BY rs.sequence ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING) AS previous
        FROM route_stops rs JOIN routes r ON r.id = rs.route_id
        WHERE rs.route_id = ${routeId} AND NOT ST_IsClosed(r.path_geom)
      ) ordered WHERE previous - distance > 50 LIMIT 1
    `);
    if (rows.length)
      throw new UnprocessableEntityException(
        'El orden de paradas retrocede sobre el trazado',
      );
  }
}
