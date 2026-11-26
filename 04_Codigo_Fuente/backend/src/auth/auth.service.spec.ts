import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { SecurityAuditService } from '../audit/security-audit.service';
import type { DrizzleDb } from '../db/database.module';
import { UserRecord } from '../db/schema';
import { WsSessionRegistry } from '../ws/ws-session.registry';
import { AuthService } from './auth.service';
import { hashOpaqueToken, hashPassword } from './password.util';

describe('AuthService', () => {
  const baseUser: UserRecord = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Laura Gómez',
    email: 'laura@ejemplo.edu.co',
    passwordHash: 'placeholder',
    role: 'USUARIO',
    isActive: true,
    createdAt: new Date('2026-11-25T10:00:00Z'),
    updatedAt: new Date('2026-11-25T10:00:00Z'),
  };

  const createConfigService = () =>
    ({
      getOrThrow: jest.fn((key: string) => {
        if (key === 'JWT_ACCESS_TTL_SECONDS') return 900;
        if (key === 'JWT_ACCESS_SECRET')
          return 'secreto-de-prueba-con-mas-de-32-caracteres';
        if (key === 'REFRESH_TTL_DAYS') return 30;
        if (key === 'PRIVACY_POLICY_VERSION') return '0.1.0-borrador';
        throw new Error(`Unexpected key ${key}`);
      }),
    }) as unknown as ConfigService;

  const createJwtService = () =>
    ({
      signAsync: jest.fn().mockResolvedValue('jwt-token-firmado'),
    }) as unknown as JwtService;

  const createAuditService = () => {
    const record = jest.fn().mockResolvedValue(undefined);
    return {
      auditService: { record } as unknown as SecurityAuditService,
      record,
    };
  };

  const createWsRegistry = () => {
    const disconnectUser = jest.fn().mockReturnValue(0);
    return {
      wsRegistry: { disconnectUser } as unknown as WsSessionRegistry,
      disconnectUser,
    };
  };

  it('rechaza registro si acceptedPrivacyVersion no coincide con la vigente', async () => {
    const db = {} as unknown as DrizzleDb;
    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
      createAuditService().auditService,
      createWsRegistry().wsRegistry,
    );

    await expect(
      service.register({
        name: 'Laura Gómez',
        email: 'laura@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
        acceptedPrivacyVersion: '0.0.1-vieja',
      }),
    ).rejects.toThrow(BadRequestException);
  });

  it('registra usuario con consentimiento PRIVACY_POLICY en transacción y devuelve expiresIn numérico', async () => {
    const selectLimit = jest.fn().mockResolvedValue([]);
    const selectWhere = jest.fn().mockReturnValue({ limit: selectLimit });
    const selectFrom = jest.fn().mockReturnValue({ where: selectWhere });

    const insertedUser: UserRecord = {
      ...baseUser,
      passwordHash: await hashPassword('ClaveSegura2026!'),
    };
    const insertReturning = jest.fn().mockResolvedValue([insertedUser]);
    const insertValuesUsers = jest
      .fn()
      .mockReturnValue({ returning: insertReturning });
    const insertValuesConsent = jest.fn().mockResolvedValue(undefined);
    const insertValuesRefresh = jest.fn().mockResolvedValue(undefined);

    const txInsert = jest
      .fn()
      .mockReturnValueOnce({ values: insertValuesUsers })
      .mockReturnValueOnce({ values: insertValuesConsent })
      .mockReturnValueOnce({ values: insertValuesRefresh });

    const db = {
      select: jest.fn().mockReturnValue({ from: selectFrom }),
      transaction: jest.fn(
        async (cb: (tx: { insert: jest.Mock }) => Promise<UserRecord>) =>
          cb({ insert: txInsert }),
      ),
    } as unknown as DrizzleDb;

    const jwtService = createJwtService();
    const service = new AuthService(
      db,
      jwtService,
      createConfigService(),
      createAuditService().auditService,
      createWsRegistry().wsRegistry,
    );
    const result = await service.register({
      name: '  Laura Gómez  ',
      email: 'LAURA@Ejemplo.edu.co',
      password: 'ClaveSegura2026!',
      acceptedPrivacyVersion: '0.1.0-borrador',
    });

    expect(result.accessToken).toBe('jwt-token-firmado');
    expect(result.refreshToken).toHaveLength(64);
    expect(result.expiresIn).toBe(900);
    expect(result.user.role).toBe('USUARIO');
    expect(result.user.isActive).toBe(true);
    expect(
      (result.user as unknown as Record<string, unknown>).passwordHash,
    ).toBeUndefined();

    const signCalls = (jwtService.signAsync as jest.Mock).mock.calls as Array<
      [{ sub: string; role: string; jti: string }]
    >;
    expect(signCalls[0]?.[0].sub).toBe(baseUser.id);
    expect(signCalls[0]?.[0].role).toBe('USUARIO');
    expect(typeof signCalls[0]?.[0].jti).toBe('string');

    const savedUserCalls = insertValuesUsers.mock.calls as Array<
      [{ email: string; role: string; passwordHash: string; isActive: boolean }]
    >;
    expect(savedUserCalls[0]?.[0].email).toBe('laura@ejemplo.edu.co');
    expect(savedUserCalls[0]?.[0].role).toBe('USUARIO');
    expect(savedUserCalls[0]?.[0].isActive).toBe(true);
    expect(savedUserCalls[0]?.[0].passwordHash).toContain('$argon2id$');

    const savedConsentCalls = insertValuesConsent.mock.calls as Array<
      [{ userId: string; consentType: string; version: string }]
    >;
    expect(savedConsentCalls[0]?.[0]).toMatchObject({
      userId: baseUser.id,
      consentType: 'PRIVACY_POLICY',
      version: '0.1.0-borrador',
    });

    const savedTokenCalls = insertValuesRefresh.mock.calls as Array<
      [{ tokenHash: string }]
    >;
    expect(savedTokenCalls[0]?.[0].tokenHash).toBe(
      hashOpaqueToken(result.refreshToken),
    );
  });

  it('lanza ConflictException cuando el correo ya existe', async () => {
    const selectLimit = jest.fn().mockResolvedValue([{ id: baseUser.id }]);
    const selectWhere = jest.fn().mockReturnValue({ limit: selectLimit });
    const selectFrom = jest.fn().mockReturnValue({ where: selectWhere });
    const db = {
      select: jest.fn().mockReturnValue({ from: selectFrom }),
    } as unknown as DrizzleDb;

    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
      createAuditService().auditService,
      createWsRegistry().wsRegistry,
    );

    await expect(
      service.register({
        name: 'Laura Gómez',
        email: 'laura@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
        acceptedPrivacyVersion: '0.1.0-borrador',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('login audita fallos con LOGIN_FAILED y rechaza cuenta inactiva', async () => {
    const validHash = await hashPassword('ClaveCorrecta123!');
    const selectLimit = jest
      .fn()
      .mockResolvedValueOnce([{ ...baseUser, passwordHash: validHash }])
      .mockResolvedValueOnce([
        { ...baseUser, passwordHash: validHash, isActive: false },
      ]);
    const selectWhere = jest.fn().mockReturnValue({ limit: selectLimit });
    const selectFrom = jest.fn().mockReturnValue({ where: selectWhere });

    const db = {
      select: jest.fn().mockReturnValue({ from: selectFrom }),
    } as unknown as DrizzleDb;

    const { auditService, record } = createAuditService();
    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
      auditService,
      createWsRegistry().wsRegistry,
    );

    await expect(
      service.login(
        { email: 'laura@ejemplo.edu.co', password: 'Mala' },
        '127.0.0.1',
      ),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      service.login(
        { email: 'laura@ejemplo.edu.co', password: 'ClaveCorrecta123!' },
        '127.0.0.1',
      ),
    ).rejects.toThrow(ForbiddenException);

    expect(record).toHaveBeenCalledTimes(2);
    expect(record).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        eventType: 'LOGIN_FAILED',
        outcome: 'FAILURE',
      }),
    );
    expect(record).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        eventType: 'LOGIN_FAILED',
        outcome: 'BLOCKED',
      }),
    );
  });

  it('refresh detecta token revocado, revoca todas las sesiones, cierra WS y audita REFRESH_REUSE_DETECTED', async () => {
    const revokedRecord = {
      token: {
        id: 'tok-1',
        userId: baseUser.id,
        tokenHash: hashOpaqueToken('token-viejo'),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date('2026-11-25T09:00:00Z'),
        replacedByTokenId: null,
        createdAt: new Date('2026-11-25T08:00:00Z'),
      },
      user: baseUser,
    };

    const selectLimit = jest.fn().mockResolvedValue([revokedRecord]);
    const selectWhere = jest.fn().mockReturnValue({ limit: selectLimit });
    const selectInnerJoin = jest.fn().mockReturnValue({ where: selectWhere });
    const selectFrom = jest
      .fn()
      .mockReturnValue({ innerJoin: selectInnerJoin });

    const updateWhere = jest.fn().mockResolvedValue(undefined);
    const updateSet = jest.fn().mockReturnValue({ where: updateWhere });

    const db = {
      select: jest.fn().mockReturnValue({ from: selectFrom }),
      update: jest.fn().mockReturnValue({ set: updateSet }),
    } as unknown as DrizzleDb;

    const { auditService, record } = createAuditService();
    const { wsRegistry, disconnectUser } = createWsRegistry();
    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
      auditService,
      wsRegistry,
    );

    await expect(
      service.refresh({ refreshToken: 'token-viejo' }, '127.0.0.1'),
    ).rejects.toThrow(UnauthorizedException);
    expect(updateSet).toHaveBeenCalledTimes(1);
    expect(disconnectUser).toHaveBeenCalledWith(
      baseUser.id,
      'Reutilización de token detectada',
    );
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({
        eventType: 'REFRESH_REUSE_DETECTED',
        outcome: 'BLOCKED',
        actorUserId: baseUser.id,
      }),
    );
  });

  it('logout con allSessions revoca tokens y cierra sockets WS del usuario', async () => {
    const updateWhere = jest.fn().mockResolvedValue(undefined);
    const updateSet = jest.fn().mockReturnValue({ where: updateWhere });
    const db = {
      update: jest.fn().mockReturnValue({ set: updateSet }),
    } as unknown as DrizzleDb;

    const { wsRegistry, disconnectUser } = createWsRegistry();
    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
      createAuditService().auditService,
      wsRegistry,
    );

    const res = await service.logout(baseUser.id, { allSessions: true });
    expect(res).toEqual({ revoked: true });
    expect(disconnectUser).toHaveBeenCalledWith(
      baseUser.id,
      'Sesión cerrada en todos los dispositivos',
    );
  });

  it('updateProfile valida currentPassword al cambiar contraseña', async () => {
    const db = {} as unknown as DrizzleDb;
    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
      createAuditService().auditService,
      createWsRegistry().wsRegistry,
    );

    await expect(
      service.updateProfile(baseUser.id, { newPassword: 'NuevaClave123!' }),
    ).rejects.toThrow(BadRequestException);
  });

  it('acceptConsent rechaza versión incorrecta para PRIVACY_POLICY y guarda BUS_LOCATION', async () => {
    const insertedConsent = {
      id: 'c-1',
      consentType: 'BUS_LOCATION' as const,
      version: '1.0',
      acceptedAt: new Date(),
      revokedAt: null,
    };

    const txUpdateWhere = jest.fn().mockResolvedValue(undefined);
    const txUpdateSet = jest.fn().mockReturnValue({ where: txUpdateWhere });
    const txInsertReturning = jest.fn().mockResolvedValue([insertedConsent]);
    const txInsertValues = jest
      .fn()
      .mockReturnValue({ returning: txInsertReturning });

    const db = {
      transaction: jest.fn(
        async (
          cb: (tx: {
            update: jest.Mock;
            insert: jest.Mock;
          }) => Promise<unknown>,
        ) =>
          cb({
            update: jest.fn().mockReturnValue({ set: txUpdateSet }),
            insert: jest.fn().mockReturnValue({ values: txInsertValues }),
          }),
      ),
    } as unknown as DrizzleDb;

    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
      createAuditService().auditService,
      createWsRegistry().wsRegistry,
    );

    await expect(
      service.acceptConsent(baseUser.id, {
        consentType: 'PRIVACY_POLICY',
        version: 'otra-version',
      }),
    ).rejects.toThrow(BadRequestException);

    const saved = await service.acceptConsent(baseUser.id, {
      consentType: 'BUS_LOCATION',
      version: '1.0',
    });
    expect(saved.consentType).toBe('BUS_LOCATION');
  });
});
