import * as crypto from 'node:crypto';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { and, desc, eq, isNull } from 'drizzle-orm';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { refreshTokens, userConsents, UserRecord, users } from '../db/schema';
import { WsSessionRegistry } from '../ws/ws-session.registry';
import { AccessTokenPayload, UserConsentItem, UserProfile } from './auth.types';
import {
  CreateConsentDto,
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
  UpdateMeDto,
} from './dto/auth.dto';
import { JWT_ALGORITHM } from './access-token.service';
import {
  generateOpaqueToken,
  getDummyPasswordHash,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from './password.util';

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  user: UserProfile;
}

export interface RefreshSessionResult {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

class ConcurrentTokenReuseError extends Error {}
class InactiveUserError extends Error {}

@Injectable()
export class AuthService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly auditService: SecurityAuditService,
    private readonly wsSessionRegistry: WsSessionRegistry,
  ) {}

  getPrivacyPolicyVersion(): string {
    return this.configService.getOrThrow<string>('PRIVACY_POLICY_VERSION');
  }

  async register(dto: RegisterDto): Promise<AuthSessionResult> {
    const currentPolicyVersion = this.getPrivacyPolicyVersion();
    if (dto.acceptedPrivacyVersion.trim() !== currentPolicyVersion) {
      throw new BadRequestException(
        'Debes aceptar la versión vigente de la política de privacidad',
      );
    }

    const email = dto.email.trim().toLowerCase();
    const name = dto.name.trim();

    const [existing] = await this.db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (existing) {
      throw new ConflictException('El correo electrónico ya está registrado');
    }

    const passwordHash = await hashPassword(dto.password);
    const now = new Date();
    const refreshToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(refreshToken);
    const expiresAt = this.computeRefreshExpiration(now);

    let createdUser: UserRecord;
    try {
      createdUser = await this.db.transaction(async (tx) => {
        const [inserted] = await tx
          .insert(users)
          .values({
            name,
            email,
            passwordHash,
            role: 'USUARIO',
            isActive: true,
          })
          .returning();

        if (!inserted) {
          throw new Error('No se pudo crear el usuario');
        }

        await tx.insert(userConsents).values({
          userId: inserted.id,
          consentType: 'PRIVACY_POLICY',
          version: currentPolicyVersion,
          acceptedAt: now,
        });

        await tx.insert(refreshTokens).values({
          userId: inserted.id,
          tokenHash,
          expiresAt,
        });

        return inserted;
      });
    } catch (error) {
      if (this.isPgUniqueViolation(error)) {
        throw new ConflictException('El correo electrónico ya está registrado');
      }
      throw error;
    }

    const { accessToken, expiresIn } = await this.signAccessToken(createdUser);

    return {
      accessToken,
      refreshToken,
      expiresIn,
      user: this.toUserProfile(createdUser),
    };
  }

  async login(dto: LoginDto, clientIp?: string): Promise<AuthSessionResult> {
    const email = dto.email.trim().toLowerCase();

    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      // Mismo coste que con un correo existente: evita enumerar cuentas por tiempo.
      await verifyPassword(await getDummyPasswordHash(), dto.password);
      await this.auditService.record({
        eventType: 'LOGIN_FAILED',
        targetType: 'user',
        outcome: 'FAILURE',
        ip: clientIp,
        metadata: { reason: 'unknown_account' },
      });
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const passwordMatches = await verifyPassword(
      user.passwordHash,
      dto.password,
    );
    if (!passwordMatches) {
      await this.auditService.record({
        eventType: 'LOGIN_FAILED',
        targetType: 'user',
        targetId: user.id,
        outcome: 'FAILURE',
        ip: clientIp,
        metadata: { reason: 'invalid_password' },
      });
      throw new UnauthorizedException('Credenciales inválidas');
    }

    if (!user.isActive) {
      await this.auditService.record({
        actorUserId: user.id,
        actorRole: user.role,
        eventType: 'LOGIN_FAILED',
        targetType: 'user',
        targetId: user.id,
        outcome: 'BLOCKED',
        ip: clientIp,
        metadata: { reason: 'inactive_account' },
      });
      throw new ForbiddenException('La cuenta de usuario está inactiva');
    }

    return this.createSession(user);
  }

  async refresh(
    dto: RefreshTokenDto,
    clientIp?: string,
  ): Promise<RefreshSessionResult> {
    const tokenHash = hashOpaqueToken(dto.refreshToken);
    const now = new Date();

    const [found] = await this.db
      .select({
        token: refreshTokens,
        user: users,
      })
      .from(refreshTokens)
      .innerJoin(users, eq(refreshTokens.userId, users.id))
      .where(eq(refreshTokens.tokenHash, tokenHash))
      .limit(1);

    if (!found) {
      throw new UnauthorizedException('Token de refresco inválido');
    }

    if (found.token.revokedAt !== null) {
      await this.handleRefreshReuse(found.user, found.token.id, now, clientIp);
    }

    if (found.token.expiresAt <= now) {
      throw new UnauthorizedException('Token de refresco expirado');
    }

    const nextRefreshToken = generateOpaqueToken();
    const nextTokenHash = hashOpaqueToken(nextRefreshToken);
    const nextExpiresAt = this.computeRefreshExpiration(now);

    let currentUser: UserRecord;
    try {
      currentUser = await this.db.transaction(async (tx) => {
        // Se relee el usuario DENTRO de la transacción y con bloqueo compartido:
        // si un administrador lo desactiva o le cambia el rol a la vez, el nuevo
        // token se emite con el estado vigente o no se emite.
        const [lockedUser] = await tx
          .select()
          .from(users)
          .where(eq(users.id, found.user.id))
          .limit(1)
          .for('share');

        if (!lockedUser) {
          throw new UnauthorizedException('Usuario no autorizado');
        }
        if (!lockedUser.isActive) {
          throw new InactiveUserError();
        }

        const [insertedNew] = await tx
          .insert(refreshTokens)
          .values({
            userId: found.user.id,
            tokenHash: nextTokenHash,
            expiresAt: nextExpiresAt,
          })
          .returning({ id: refreshTokens.id });

        if (!insertedNew) {
          throw new Error('No se pudo emitir el nuevo token de refresco');
        }

        const [revokedOld] = await tx
          .update(refreshTokens)
          .set({
            revokedAt: now,
            replacedByTokenId: insertedNew.id,
          })
          .where(
            and(
              eq(refreshTokens.id, found.token.id),
              isNull(refreshTokens.revokedAt),
            ),
          )
          .returning({ id: refreshTokens.id });

        if (!revokedOld) {
          throw new ConcurrentTokenReuseError();
        }

        return lockedUser;
      });
    } catch (error) {
      if (error instanceof ConcurrentTokenReuseError) {
        await this.handleRefreshReuse(
          found.user,
          found.token.id,
          now,
          clientIp,
        );
      }
      if (error instanceof InactiveUserError) {
        await this.revokeAllUserTokens(found.user.id, now);
        this.wsSessionRegistry.disconnectUser(
          found.user.id,
          'La cuenta de usuario está inactiva',
        );
        throw new ForbiddenException('La cuenta de usuario está inactiva');
      }
      throw error;
    }

    const { accessToken, expiresIn } = await this.signAccessToken(currentUser);

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      expiresIn,
    };
  }

  async logout(userId: string, dto: LogoutDto): Promise<{ revoked: true }> {
    const now = new Date();
    if (dto.allSessions) {
      await this.revokeAllUserTokens(userId, now);
      this.wsSessionRegistry.disconnectUser(
        userId,
        'Sesión cerrada en todos los dispositivos',
      );
      return { revoked: true };
    }

    if (!dto.refreshToken || dto.refreshToken.trim().length === 0) {
      throw new BadRequestException(
        'Debes indicar refreshToken o allSessions=true',
      );
    }

    const tokenHash = hashOpaqueToken(dto.refreshToken);
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(refreshTokens.tokenHash, tokenHash),
          eq(refreshTokens.userId, userId),
          isNull(refreshTokens.revokedAt),
        ),
      );

    return { revoked: true };
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new UnauthorizedException('Usuario no autorizado');
    }
    if (!user.isActive) {
      throw new ForbiddenException('La cuenta de usuario está inactiva');
    }

    return this.toUserProfile(user);
  }

  async updateProfile(userId: string, dto: UpdateMeDto): Promise<UserProfile> {
    if (dto.newPassword !== undefined && dto.currentPassword === undefined) {
      throw new BadRequestException(
        'Debes indicar la contraseña actual para cambiarla',
      );
    }
    if (dto.currentPassword !== undefined && dto.newPassword === undefined) {
      throw new BadRequestException('Debes indicar la nueva contraseña');
    }
    if (dto.name === undefined && dto.newPassword === undefined) {
      throw new BadRequestException(
        'Debes enviar al menos un campo para actualizar',
      );
    }

    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user) {
      throw new UnauthorizedException('Usuario no autorizado');
    }
    if (!user.isActive) {
      throw new ForbiddenException('La cuenta de usuario está inactiva');
    }

    const now = new Date();
    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: now,
    };

    if (dto.name !== undefined) {
      updates.name = dto.name.trim();
    }

    let passwordChanged = false;
    if (dto.newPassword !== undefined && dto.currentPassword !== undefined) {
      const currentValid = await verifyPassword(
        user.passwordHash,
        dto.currentPassword,
      );
      if (!currentValid) {
        throw new UnauthorizedException('La contraseña actual es incorrecta');
      }
      updates.passwordHash = await hashPassword(dto.newPassword);
      passwordChanged = true;
    }

    const [updated] = await this.db
      .update(users)
      .set(updates)
      .where(eq(users.id, userId))
      .returning();

    if (!updated) {
      throw new UnauthorizedException('Usuario no autorizado');
    }

    if (passwordChanged) {
      await this.revokeAllUserTokens(userId, now);
      this.wsSessionRegistry.disconnectUser(userId, 'Contraseña actualizada');
    }

    return this.toUserProfile(updated);
  }

  async getConsents(userId: string): Promise<UserConsentItem[]> {
    const rows = await this.db
      .select({
        id: userConsents.id,
        consentType: userConsents.consentType,
        version: userConsents.version,
        acceptedAt: userConsents.acceptedAt,
        revokedAt: userConsents.revokedAt,
      })
      .from(userConsents)
      .where(eq(userConsents.userId, userId))
      .orderBy(desc(userConsents.acceptedAt));

    return rows;
  }

  async acceptConsent(
    userId: string,
    dto: CreateConsentDto,
  ): Promise<UserConsentItem> {
    const version = dto.version.trim();
    if (dto.consentType === 'PRIVACY_POLICY') {
      const currentPolicyVersion = this.getPrivacyPolicyVersion();
      if (version !== currentPolicyVersion) {
        throw new BadRequestException(
          'La versión de la política de privacidad no coincide con la vigente',
        );
      }
    }

    const now = new Date();
    const created = await this.db.transaction(async (tx) => {
      await tx
        .update(userConsents)
        .set({ revokedAt: now })
        .where(
          and(
            eq(userConsents.userId, userId),
            eq(userConsents.consentType, dto.consentType),
            isNull(userConsents.revokedAt),
          ),
        );

      const [inserted] = await tx
        .insert(userConsents)
        .values({
          userId,
          consentType: dto.consentType,
          version,
          acceptedAt: now,
        })
        .returning({
          id: userConsents.id,
          consentType: userConsents.consentType,
          version: userConsents.version,
          acceptedAt: userConsents.acceptedAt,
          revokedAt: userConsents.revokedAt,
        });

      if (!inserted) {
        throw new Error('No fue posible registrar el consentimiento');
      }
      return inserted;
    });

    return created;
  }

  private async handleRefreshReuse(
    user: UserRecord,
    tokenId: string,
    when: Date,
    clientIp?: string,
  ): Promise<never> {
    await this.revokeAllUserTokens(user.id, when);
    this.wsSessionRegistry.disconnectUser(
      user.id,
      'Reutilización de token detectada',
    );
    await this.auditService.record({
      actorUserId: user.id,
      actorRole: user.role,
      eventType: 'REFRESH_REUSE_DETECTED',
      targetType: 'refresh_token',
      targetId: tokenId,
      outcome: 'BLOCKED',
      ip: clientIp,
    });
    throw new UnauthorizedException('Token de refresco revocado');
  }

  private async createSession(user: UserRecord): Promise<AuthSessionResult> {
    const now = new Date();
    const refreshToken = generateOpaqueToken();
    const tokenHash = hashOpaqueToken(refreshToken);
    const expiresAt = this.computeRefreshExpiration(now);

    await this.db.insert(refreshTokens).values({
      userId: user.id,
      tokenHash,
      expiresAt,
    });

    const { accessToken, expiresIn } = await this.signAccessToken(user);

    return {
      accessToken,
      refreshToken,
      expiresIn,
      user: this.toUserProfile(user),
    };
  }

  private async signAccessToken(
    user: UserRecord,
  ): Promise<{ accessToken: string; expiresIn: number }> {
    const expiresIn = this.configService.getOrThrow<number>(
      'JWT_ACCESS_TTL_SECONDS',
    );
    const secret = this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
    const payload: AccessTokenPayload = {
      sub: user.id,
      role: user.role,
      jti: crypto.randomUUID(),
    };

    const accessToken = await this.jwtService.signAsync(payload, {
      secret,
      expiresIn,
      algorithm: JWT_ALGORITHM,
    });

    return { accessToken, expiresIn };
  }

  private computeRefreshExpiration(from: Date): Date {
    const days = this.configService.getOrThrow<number>('REFRESH_TTL_DAYS');
    return new Date(from.getTime() + days * MS_PER_DAY);
  }

  private async revokeAllUserTokens(userId: string, when: Date): Promise<void> {
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: when })
      .where(
        and(eq(refreshTokens.userId, userId), isNull(refreshTokens.revokedAt)),
      );
  }

  private toUserProfile(user: UserRecord): UserProfile {
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      isActive: user.isActive,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  private isPgUniqueViolation(error: unknown): boolean {
    if (typeof error !== 'object' || error === null) {
      return false;
    }
    const directCode = (error as { code?: unknown }).code;
    if (directCode === '23505') {
      return true;
    }
    const cause = (error as { cause?: unknown }).cause;
    if (typeof cause === 'object' && cause !== null) {
      return (cause as { code?: unknown }).code === '23505';
    }
    return false;
  }
}
