import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Inject,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { and, eq, isNull } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import { DRIZZLE_DB } from '../db/database.tokens';
import { refreshTokens, UserRecord, users } from '../db/schema';
import { AccessTokenPayload, UserProfile } from './auth.types';
import {
  LoginDto,
  LogoutDto,
  RefreshTokenDto,
  RegisterDto,
  UpdateMeDto,
} from './dto/auth.dto';
import {
  generateOpaqueToken,
  hashOpaqueToken,
  hashPassword,
  verifyPassword,
} from './password.util';

export interface AuthSessionResult {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: string;
  user: UserProfile;
}

const MS_PER_DAY = 24 * 60 * 60 * 1000;

@Injectable()
export class AuthService {
  constructor(
    @Inject(DRIZZLE_DB) private readonly db: DrizzleDb,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
  ) {}

  async register(dto: RegisterDto): Promise<AuthSessionResult> {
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

    let createdUser: UserRecord;
    try {
      const [inserted] = await this.db
        .insert(users)
        .values({
          name,
          email,
          passwordHash,
          role: 'USUARIO',
          active: true,
        })
        .returning();

      if (!inserted) {
        throw new Error('No se pudo crear el usuario');
      }
      createdUser = inserted;
    } catch (error) {
      if (this.isPgUniqueViolation(error)) {
        throw new ConflictException('El correo electrónico ya está registrado');
      }
      throw error;
    }

    return this.createSession(createdUser);
  }

  async login(dto: LoginDto): Promise<AuthSessionResult> {
    const email = dto.email.trim().toLowerCase();

    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.email, email))
      .limit(1);

    if (!user) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    const passwordMatches = await verifyPassword(
      user.passwordHash,
      dto.password,
    );
    if (!passwordMatches) {
      throw new UnauthorizedException('Credenciales inválidas');
    }

    if (!user.active) {
      throw new ForbiddenException('La cuenta de usuario está inactiva');
    }

    return this.createSession(user);
  }

  async refresh(dto: RefreshTokenDto): Promise<AuthSessionResult> {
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
      await this.revokeAllUserTokens(found.user.id, now);
      throw new UnauthorizedException('Token de refresco revocado');
    }

    if (found.token.expiresAt <= now) {
      throw new UnauthorizedException('Token de refresco expirado');
    }

    if (!found.user.active) {
      await this.revokeAllUserTokens(found.user.id, now);
      throw new ForbiddenException('La cuenta de usuario está inactiva');
    }

    const nextRefreshToken = generateOpaqueToken();
    const nextTokenHash = hashOpaqueToken(nextRefreshToken);
    const nextExpiresAt = this.computeRefreshExpiration(now);

    const rotated = await this.db.transaction(async (tx) => {
      const [revokedOld] = await tx
        .update(refreshTokens)
        .set({ revokedAt: now })
        .where(
          and(
            eq(refreshTokens.id, found.token.id),
            isNull(refreshTokens.revokedAt),
          ),
        )
        .returning({ id: refreshTokens.id });

      if (!revokedOld) {
        return false;
      }

      await tx.insert(refreshTokens).values({
        userId: found.user.id,
        tokenHash: nextTokenHash,
        expiresAt: nextExpiresAt,
      });

      return true;
    });

    if (!rotated) {
      await this.revokeAllUserTokens(found.user.id, now);
      throw new UnauthorizedException('Token de refresco revocado');
    }

    const { accessToken, expiresIn } = await this.signAccessToken(found.user);

    return {
      accessToken,
      refreshToken: nextRefreshToken,
      tokenType: 'Bearer',
      expiresIn,
      user: this.toUserProfile(found.user),
    };
  }

  async logout(dto: LogoutDto): Promise<void> {
    const tokenHash = hashOpaqueToken(dto.refreshToken);
    await this.db
      .update(refreshTokens)
      .set({ revokedAt: new Date() })
      .where(
        and(
          eq(refreshTokens.tokenHash, tokenHash),
          isNull(refreshTokens.revokedAt),
        ),
      );
  }

  async getProfile(userId: string): Promise<UserProfile> {
    const [user] = await this.db
      .select()
      .from(users)
      .where(eq(users.id, userId))
      .limit(1);

    if (!user || !user.active) {
      throw new UnauthorizedException('Usuario no autorizado');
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

    if (!user || !user.active) {
      throw new UnauthorizedException('Usuario no autorizado');
    }

    const updates: Partial<typeof users.$inferInsert> = {
      updatedAt: new Date(),
    };

    if (dto.name !== undefined) {
      updates.name = dto.name.trim();
    }

    if (dto.newPassword !== undefined && dto.currentPassword !== undefined) {
      const currentValid = await verifyPassword(
        user.passwordHash,
        dto.currentPassword,
      );
      if (!currentValid) {
        throw new UnauthorizedException('La contraseña actual es incorrecta');
      }
      updates.passwordHash = await hashPassword(dto.newPassword);
    }

    const [updated] = await this.db
      .update(users)
      .set(updates)
      .where(eq(users.id, userId))
      .returning();

    if (!updated) {
      throw new UnauthorizedException('Usuario no autorizado');
    }

    return this.toUserProfile(updated);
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
      tokenType: 'Bearer',
      expiresIn,
      user: this.toUserProfile(user),
    };
  }

  private async signAccessToken(
    user: UserRecord,
  ): Promise<{ accessToken: string; expiresIn: string }> {
    const ttl = this.configService.getOrThrow<string>('JWT_ACCESS_TTL');
    const secret = this.configService.getOrThrow<string>('JWT_ACCESS_SECRET');
    const payload: AccessTokenPayload = {
      sub: user.id,
      role: user.role,
    };

    const expiresIn: JwtSignOptions['expiresIn'] = /^\d+$/.test(ttl)
      ? Number(ttl)
      : (ttl as JwtSignOptions['expiresIn']);

    const accessToken = await this.jwtService.signAsync(payload, {
      secret,
      expiresIn,
    });

    return { accessToken, expiresIn: ttl };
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
      active: user.active,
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
