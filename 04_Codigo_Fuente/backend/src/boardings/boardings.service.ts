import { ForbiddenException, Inject, Injectable } from '@nestjs/common';
import { and, eq } from 'drizzle-orm';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { AuthenticatedUser } from '../auth/auth.types';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { boardings, qrSigningKeys, stops, trips, users } from '../db/schema';
import type { Transaction } from '../fleet/fleet-db';
import type { QrVerifier } from '../qr/qr-crypto';
import { QrKeysService } from '../qr/qr-keys.service';
import type {
  BoardingBatchResponse,
  BoardingEventDto,
  BoardingResult,
  BoardingStatus,
} from './boardings.dto';

const reasons: Record<BoardingStatus, string | null> = {
  ACCEPTED: null,
  DUPLICATE_EVENT: null,
  REJECTED_EXPIRED: 'Escaneo fuera de la ventana permitida',
  REJECTED_SIGNATURE: 'Código QR inválido',
  REJECTED_REPLAY: 'Código QR ya utilizado',
  REJECTED_INACTIVE_USER: 'Pasajero no habilitado',
  REJECTED_INVALID_TRIP: 'Viaje inválido para este escaneo',
  REJECTED_DUPLICATE_IN_TRIP:
    'Ya existe un abordaje del pasajero en este viaje',
};

const minute = 60000;
const hour = 60 * minute;

@Injectable()
export class BoardingsService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly qrKeys: QrKeysService,
    private readonly audit: SecurityAuditService,
  ) {}

  async sync(
    items: BoardingEventDto[],
    actor: AuthenticatedUser,
  ): Promise<BoardingBatchResponse> {
    this.qrKeys.assertFeatureEnabled();
    const now = new Date();
    const verifier = await this.qrKeys.createVerifier();
    const oldest = now.getTime() - this.qrKeys.getOfflineMaxSyncHours() * hour;
    const results: BoardingResult[] = [];
    let accepted = 0;
    let duplicates = 0;
    for (const item of items) {
      const result = await this.db.transaction((tx) =>
        this.syncEvent(tx, item, actor.userId, verifier, now, oldest),
      );
      if (result.status === 'ACCEPTED') accepted++;
      if (result.status === 'DUPLICATE_EVENT') duplicates++;
      if (result.status === 'REJECTED_REPLAY') {
        await this.audit.record({
          actorUserId: actor.userId,
          actorRole: actor.role,
          eventType: 'QR_REPLAY_DETECTED',
          targetType: 'trip',
          targetId: item.tripId,
          outcome: 'BLOCKED',
        });
      }
      results.push(result);
    }
    return {
      processed: items.length,
      accepted,
      duplicates,
      rejected: items.length - accepted - duplicates,
      results,
    };
  }

  private async syncEvent(
    tx: Transaction,
    item: BoardingEventDto,
    operatorId: string,
    verifier: QrVerifier,
    now: Date,
    oldest: number,
  ) {
    const response = (
      status: BoardingStatus,
      boardingId: string | null = null,
    ): BoardingResult => ({
      clientEventId: item.clientEventId,
      status,
      boardingId,
      reason: reasons[status],
    });
    if (
      await tx.$count(
        boardings,
        eq(boardings.clientEventId, item.clientEventId),
      )
    ) {
      return response('DUPLICATE_EVENT');
    }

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
      .for('share');
    if (!operator) throw new ForbiddenException('Operador no habilitado');
    const [trip] = await tx
      .select({
        id: trips.id,
        busId: trips.busId,
        routeId: trips.routeId,
        startedAt: trips.startedAt,
        endedAt: trips.endedAt,
      })
      .from(trips)
      .where(
        and(eq(trips.id, item.tripId), eq(trips.operatorUserId, operatorId)),
      )
      .for('share');

    const scannedAt = new Date(item.scannedAt);
    const scan = scannedAt.getTime();
    if (
      !trip ||
      scan < trip.startedAt.getTime() - 5 * minute ||
      (trip.endedAt && scan > trip.endedAt.getTime() + 15 * minute)
    ) {
      return response('REJECTED_INVALID_TRIP');
    }
    const verification = verifier.verify(item.qrToken, scan);
    if (!verification.valid) return response(verification.boardingStatus);
    const { sub, jti, kid } = verification.payload;
    // Serializa la aceptación con una rotación o revocación de la clave.
    const [key] = await tx
      .select({
        status: qrSigningKeys.status,
        verifyUntil: qrSigningKeys.verifyUntil,
      })
      .from(qrSigningKeys)
      .where(eq(qrSigningKeys.kid, kid))
      .for('share');
    if (
      !key ||
      key.status === 'REVOKED' ||
      (key.status === 'VERIFY_ONLY' &&
        (!key.verifyUntil || key.verifyUntil < scannedAt))
    ) {
      return response('REJECTED_SIGNATURE');
    }
    if (scan < oldest || scan > now.getTime())
      return response('REJECTED_EXPIRED');

    const [passenger] = await tx
      .select({ id: users.id })
      .from(users)
      .where(
        and(
          eq(users.id, sub),
          eq(users.role, 'USUARIO'),
          eq(users.isActive, true),
        ),
      )
      .for('share');
    if (!passenger) return response('REJECTED_INACTIVE_USER');
    const [stop] = item.stopId
      ? await tx
          .select({ id: stops.id })
          .from(stops)
          .where(eq(stops.id, item.stopId))
          .for('key share')
      : [];
    const [boarding] = await tx
      .insert(boardings)
      .values({
        clientEventId: item.clientEventId,
        tripId: trip.id,
        busId: trip.busId,
        routeId: trip.routeId,
        operatorUserId: operatorId,
        passengerUserId: passenger.id,
        stopId: stop?.id ?? null,
        qrJti: jti,
        qrKid: kid,
        wasOffline: item.wasOffline,
        scannedAt,
        syncedAt: now,
      })
      .onConflictDoNothing()
      .returning({ id: boardings.id });
    if (boarding) return response('ACCEPTED', boarding.id);
    // Una inserción concurrente puede haber ganado cualquiera de los índices.
    if (
      await tx.$count(
        boardings,
        eq(boardings.clientEventId, item.clientEventId),
      )
    ) {
      return response('DUPLICATE_EVENT');
    }
    if (await tx.$count(boardings, eq(boardings.qrJti, jti)))
      return response('REJECTED_REPLAY');
    return response('REJECTED_DUPLICATE_IN_TRIP');
  }
}
