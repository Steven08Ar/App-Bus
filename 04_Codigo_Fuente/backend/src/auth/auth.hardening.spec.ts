import { ForbiddenException, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { DrizzleDb } from '../db/database.module';
import { UserRecord } from '../db/schema';
import { WsSessionRegistry } from '../ws/ws-session.registry';
import { AccessTokenService, JWT_ALGORITHM } from './access-token.service';
import { AuthService } from './auth.service';
import { RefreshTokenDto } from './dto/auth.dto';
import {
  getDummyPasswordHash,
  hashPassword,
  verifyPassword,
} from './password.util';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';

const baseUser: UserRecord = {
  id: '00000000-0000-4000-8000-000000000020',
  name: 'Usuario Prueba',
  email: 'usuario.prueba@ejemplo.invalid',
  passwordHash: 'placeholder',
  role: 'USUARIO',
  isActive: true,
  createdAt: new Date('2026-11-30T10:00:00Z'),
  updatedAt: new Date('2026-11-30T10:00:00Z'),
};

const SECRET = 'secreto-de-prueba-con-mas-de-32-caracteres';

function createConfigService(): ConfigService {
  return {
    getOrThrow: jest.fn((key: string) => {
      if (key === 'JWT_ACCESS_TTL_SECONDS') return 900;
      if (key === 'JWT_ACCESS_SECRET') return SECRET;
      if (key === 'REFRESH_TTL_DAYS') return 30;
      if (key === 'PRIVACY_POLICY_VERSION') return '0.1.0-borrador';
      throw new Error(`Clave inesperada ${key}`);
    }),
  } as unknown as ConfigService;
}

function createDeps() {
  const signAsync = jest.fn().mockResolvedValue('jwt-firmado');
  const record = jest.fn().mockResolvedValue(undefined);
  const disconnectUser = jest.fn().mockReturnValue(0);
  return {
    jwtService: { signAsync } as unknown as JwtService,
    signAsync,
    auditService: { record } as unknown as SecurityAuditService,
    record,
    wsRegistry: { disconnectUser } as unknown as WsSessionRegistry,
    disconnectUser,
  };
}

/**
 * Simula la base para refresh(): la consulta inicial (fuera de la transacción)
 * devuelve `outsideUser`, y la relectura bloqueada dentro de la transacción
 * devuelve `lockedUser`.
 */
function createRefreshDb(outsideUser: UserRecord, lockedUser: UserRecord) {
  const found = {
    token: {
      id: '00000000-0000-4000-8000-0000000000aa',
      userId: outsideUser.id,
      tokenHash: 'hash',
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt: null,
      replacedByTokenId: null,
      createdAt: new Date(),
    },
    user: outsideUser,
  };

  const outerLimit = jest.fn().mockResolvedValue([found]);
  const outerWhere = jest.fn().mockReturnValue({ limit: outerLimit });
  const innerJoin = jest.fn().mockReturnValue({ where: outerWhere });
  const outerFrom = jest.fn().mockReturnValue({ innerJoin });

  const lockFor = jest.fn().mockResolvedValue([lockedUser]);
  const txLimit = jest.fn().mockReturnValue({ for: lockFor });
  const txWhere = jest.fn().mockReturnValue({ limit: txLimit });
  const txFrom = jest.fn().mockReturnValue({ where: txWhere });

  const txInsertReturning = jest
    .fn()
    .mockResolvedValue([{ id: '00000000-0000-4000-8000-0000000000bb' }]);
  const txUpdateReturning = jest
    .fn()
    .mockResolvedValue([{ id: found.token.id }]);
  const tx = {
    select: jest.fn().mockReturnValue({ from: txFrom }),
    insert: jest.fn().mockReturnValue({
      values: jest.fn().mockReturnValue({ returning: txInsertReturning }),
    }),
    update: jest.fn().mockReturnValue({
      set: jest.fn().mockReturnValue({
        where: jest.fn().mockReturnValue({ returning: txUpdateReturning }),
      }),
    }),
  };

  const revokeAllWhere = jest.fn().mockResolvedValue(undefined);
  const db = {
    select: jest.fn().mockReturnValue({ from: outerFrom }),
    transaction: jest.fn(async (cb: (t: typeof tx) => Promise<unknown>) =>
      cb(tx),
    ),
    update: jest.fn().mockReturnValue({
      set: jest.fn().mockReturnValue({ where: revokeAllWhere }),
    }),
  } as unknown as DrizzleDb;

  return { db, lockFor, txInsertReturning, revokeAllWhere };
}

describe('Endurecimiento de autenticación', () => {
  describe('Argon2id', () => {
    it('usa parámetros explícitos (m=19456, t=2, p=1)', async () => {
      const hash = await hashPassword('ClaveDePrueba123!');
      expect(hash).toMatch(/^\$argon2id\$v=19\$m=19456,t=2,p=1\$/);
      await expect(verifyPassword(hash, 'ClaveDePrueba123!')).resolves.toBe(
        true,
      );
    });

    it('el hash ficticio es Argon2id, estable y no coincide con contraseñas', async () => {
      const first = await getDummyPasswordHash();
      const second = await getDummyPasswordHash();
      expect(first).toBe(second);
      expect(first).toMatch(/^\$argon2id\$/);
      await expect(verifyPassword(first, 'cualquier-clave')).resolves.toBe(
        false,
      );
    });
  });

  describe('login en tiempo constante', () => {
    it('con un correo inexistente cuesta lo mismo que con contraseña errónea', async () => {
      const deps = createDeps();
      const existing: UserRecord = {
        ...baseUser,
        passwordHash: await hashPassword('ClaveCorrecta123!'),
      };
      let nextUser: UserRecord[] = [];
      const limit = jest.fn(() => Promise.resolve(nextUser));
      const db = {
        select: jest.fn().mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({ limit }),
          }),
        }),
      } as unknown as DrizzleDb;
      const service = new AuthService(
        db,
        deps.jwtService,
        createConfigService(),
        deps.auditService,
        deps.wsRegistry,
      );

      await getDummyPasswordHash(); // calentar: el hash ficticio se crea una vez

      const measure = async (users: UserRecord[]): Promise<number> => {
        nextUser = users;
        const start = process.hrtime.bigint();
        await expect(
          service.login({ email: baseUser.email, password: 'ClaveMala123!' }),
        ).rejects.toThrow(UnauthorizedException);
        return Number(process.hrtime.bigint() - start) / 1e6;
      };

      const unknownMs = await measure([]);
      const wrongPasswordMs = await measure([existing]);

      // Sin el hash ficticio, el correo inexistente respondía en ~1 ms frente a
      // decenas de ms de Argon2id. Ahora ambos casos verifican un hash.
      expect(unknownMs).toBeGreaterThan(wrongPasswordMs * 0.4);
      expect(deps.record).toHaveBeenCalledWith(
        expect.objectContaining({
          eventType: 'LOGIN_FAILED',
          metadata: { reason: 'unknown_account' },
        }),
      );
    });
  });

  describe('refresh revalida al usuario dentro de la transacción', () => {
    it('rechaza con 403, revoca sesiones y cierra sockets si se desactivó durante el refresco', async () => {
      const deps = createDeps();
      const { db, lockFor, txInsertReturning, revokeAllWhere } =
        createRefreshDb(baseUser, { ...baseUser, isActive: false });
      const service = new AuthService(
        db,
        deps.jwtService,
        createConfigService(),
        deps.auditService,
        deps.wsRegistry,
      );

      await expect(
        service.refresh({ refreshToken: 'a'.repeat(64) }),
      ).rejects.toThrow(ForbiddenException);
      expect(lockFor).toHaveBeenCalledWith('share');
      expect(txInsertReturning).not.toHaveBeenCalled();
      expect(revokeAllWhere).toHaveBeenCalled();
      expect(deps.disconnectUser).toHaveBeenCalledWith(
        baseUser.id,
        'La cuenta de usuario está inactiva',
      );
      expect(deps.signAsync).not.toHaveBeenCalled();
    });

    it('firma el nuevo token con el rol vigente leído en la transacción y con HS256', async () => {
      const deps = createDeps();
      const { db } = createRefreshDb(baseUser, { ...baseUser, role: 'BUS' });
      const service = new AuthService(
        db,
        deps.jwtService,
        createConfigService(),
        deps.auditService,
        deps.wsRegistry,
      );

      const result = await service.refresh({ refreshToken: 'a'.repeat(64) });
      expect(result.accessToken).toBe('jwt-firmado');

      const [payload, options] = deps.signAsync.mock.calls[0] as [
        { role: string },
        { algorithm: string },
      ];
      expect(payload.role).toBe('BUS');
      expect(options.algorithm).toBe(JWT_ALGORITHM);
    });
  });

  describe('AccessTokenService', () => {
    it('verifica solo con HS256 y devuelve la caducidad del token', async () => {
      const verifyAsync = jest.fn().mockResolvedValue({
        sub: baseUser.id,
        role: 'USUARIO',
        jti: 'jti-1',
        iat: 1_800_000_000,
        exp: 1_800_000_900,
      });
      const limit = jest.fn().mockResolvedValue([
        {
          id: baseUser.id,
          role: 'USUARIO',
          email: baseUser.email,
          name: baseUser.name,
          isActive: true,
        },
      ]);
      const db = {
        select: jest.fn().mockReturnValue({
          from: jest.fn().mockReturnValue({
            where: jest.fn().mockReturnValue({ limit }),
          }),
        }),
      } as unknown as DrizzleDb;
      const service = new AccessTokenService(
        { verifyAsync } as unknown as JwtService,
        createConfigService(),
        db,
        createDeps().wsRegistry,
      );

      const user = await service.verifyActiveUser('token');
      expect(verifyAsync).toHaveBeenCalledWith('token', {
        secret: SECRET,
        algorithms: ['HS256'],
      });
      expect(user.tokenExpiresAt).toBe(1_800_000_900_000);
    });
  });

  describe('DTO de refresco', () => {
    it('rechaza tokens de más de 128 caracteres', async () => {
      const dto = plainToInstance(RefreshTokenDto, {
        refreshToken: 'x'.repeat(129),
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('refreshToken');
    });
  });
});
