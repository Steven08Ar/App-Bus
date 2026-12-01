import * as crypto from 'node:crypto';
import { HttpException, HttpStatus, Injectable } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import type { AuthenticatedUser } from '../auth/auth.types';
import { QR_PAYLOAD_VERSION, signQrToken } from './qr-crypto';
import { QrKeysService } from './qr-keys.service';

export interface IssuedQrToken {
  qrToken: string;
  jti: string;
  kid: string;
  issuedAt: string;
  expiresAt: string;
  ttlSeconds: number;
}

const RATE_WINDOW_MS = 60_000;

export class QrRateLimitException extends HttpException {
  constructor(readonly retryAfterSeconds: number) {
    super(
      'Límite de códigos QR por minuto excedido',
      HttpStatus.TOO_MANY_REQUESTS,
    );
  }
}

@Injectable()
export class QrService {
  /**
   * Límite por usuario (no por IP): muchos estudiantes comparten la red de la
   * universidad. Se guarda en memoria; con varias instancias del backend haría
   * falta un almacén compartido.
   */
  private readonly issuedAtByUser = new Map<string, number[]>();

  constructor(
    private readonly keysService: QrKeysService,
    private readonly configService: ConfigService,
  ) {}

  async issueToken(
    user: AuthenticatedUser,
    now = Date.now(),
  ): Promise<IssuedQrToken> {
    this.keysService.assertFeatureEnabled();
    this.consumeRateLimit(user.userId, now);

    const signingKey = await this.keysService.getActiveSigningKey();
    const ttlSeconds = this.configService.get<number>('QR_TTL_SECONDS') ?? 60;
    const iat = Math.floor(now / 1000);
    const exp = iat + ttlSeconds;
    const jti = crypto.randomUUID();

    const qrToken = signQrToken(
      {
        v: QR_PAYLOAD_VERSION,
        kid: signingKey.kid,
        sub: user.userId,
        jti,
        iat,
        exp,
      },
      signingKey.privateKey,
    );

    return {
      qrToken,
      jti,
      kid: signingKey.kid,
      issuedAt: new Date(iat * 1000).toISOString(),
      expiresAt: new Date(exp * 1000).toISOString(),
      ttlSeconds,
    };
  }

  private consumeRateLimit(userId: string, now: number): void {
    const limit =
      this.configService.get<number>('QR_TOKEN_RATE_LIMIT_PER_MINUTE') ?? 6;
    const recent = (this.issuedAtByUser.get(userId) ?? []).filter(
      (ts) => now - ts < RATE_WINDOW_MS,
    );
    if (recent.length >= limit) {
      this.issuedAtByUser.set(userId, recent);
      const remainingMs = Math.min(...recent) + RATE_WINDOW_MS - now;
      throw new QrRateLimitException(
        Math.max(1, Math.ceil(remainingMs / 1000)),
      );
    }
    recent.push(now);
    this.issuedAtByUser.set(userId, recent);
    this.pruneIfLarge(now);
  }

  /** Evita que el mapa crezca sin límite con usuarios que ya no piden códigos. */
  private pruneIfLarge(now: number): void {
    if (this.issuedAtByUser.size < 10_000) {
      return;
    }
    for (const [userId, stamps] of this.issuedAtByUser) {
      if (stamps.every((ts) => now - ts >= RATE_WINDOW_MS)) {
        this.issuedAtByUser.delete(userId);
      }
    }
  }
}
