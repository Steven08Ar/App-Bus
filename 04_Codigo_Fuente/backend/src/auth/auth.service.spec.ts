import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import type { DrizzleDb } from '../db/database.module';
import { UserRecord } from '../db/schema';
import { AuthService } from './auth.service';
import { hashOpaqueToken, hashPassword } from './password.util';

describe('AuthService', () => {
  const baseUser: UserRecord = {
    id: '00000000-0000-4000-8000-000000000010',
    name: 'Laura Gómez',
    email: 'laura@ejemplo.edu.co',
    passwordHash: 'placeholder',
    role: 'USUARIO',
    active: true,
    createdAt: new Date('2026-11-25T10:00:00Z'),
    updatedAt: new Date('2026-11-25T10:00:00Z'),
  };

  const createConfigService = () =>
    ({
      getOrThrow: jest.fn((key: string) => {
        if (key === 'JWT_ACCESS_TTL') return '900s';
        if (key === 'JWT_ACCESS_SECRET')
          return 'secreto-de-prueba-con-mas-de-32-caracteres';
        if (key === 'REFRESH_TTL_DAYS') return 30;
        throw new Error(`Unexpected key ${key}`);
      }),
    }) as unknown as ConfigService;

  const createJwtService = () =>
    ({
      signAsync: jest.fn().mockResolvedValue('jwt-token-firmado'),
    }) as unknown as JwtService;

  it('registra usuario nuevo con rol USUARIO y guarda refresh token como hash SHA-256', async () => {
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
    const insertValuesRefresh = jest.fn().mockResolvedValue(undefined);

    const insertMock = jest
      .fn()
      .mockReturnValueOnce({ values: insertValuesUsers })
      .mockReturnValueOnce({ values: insertValuesRefresh });

    const db = {
      select: jest.fn().mockReturnValue({ from: selectFrom }),
      insert: insertMock,
    } as unknown as DrizzleDb;

    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
    );
    const result = await service.register({
      name: '  Laura Gómez  ',
      email: 'LAURA@Ejemplo.edu.co',
      password: 'ClaveSegura2026!',
    });

    expect(result.accessToken).toBe('jwt-token-firmado');
    expect(result.refreshToken).toHaveLength(64);
    expect(result.user.role).toBe('USUARIO');
    expect(
      (result.user as unknown as Record<string, unknown>).passwordHash,
    ).toBeUndefined();

    const savedUserCalls = insertValuesUsers.mock.calls as Array<
      [{ email: string; role: string; passwordHash: string }]
    >;
    const savedUserCall = savedUserCalls[0]?.[0];
    expect(savedUserCall?.email).toBe('laura@ejemplo.edu.co');
    expect(savedUserCall?.role).toBe('USUARIO');
    expect(savedUserCall?.passwordHash).toContain('$argon2id$');

    const savedTokenCalls = insertValuesRefresh.mock.calls as Array<
      [{ tokenHash: string }]
    >;
    const savedTokenCall = savedTokenCalls[0]?.[0];
    expect(savedTokenCall?.tokenHash).toBe(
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
    );

    await expect(
      service.register({
        name: 'Laura Gómez',
        email: 'laura@ejemplo.edu.co',
        password: 'ClaveSegura2026!',
      }),
    ).rejects.toThrow(ConflictException);
  });

  it('login rechaza contraseña incorrecta y cuenta inactiva', async () => {
    const validHash = await hashPassword('ClaveCorrecta123!');
    const selectLimit = jest
      .fn()
      .mockResolvedValueOnce([{ ...baseUser, passwordHash: validHash }])
      .mockResolvedValueOnce([
        { ...baseUser, passwordHash: validHash, active: false },
      ]);
    const selectWhere = jest.fn().mockReturnValue({ limit: selectLimit });
    const selectFrom = jest.fn().mockReturnValue({ where: selectWhere });

    const db = {
      select: jest.fn().mockReturnValue({ from: selectFrom }),
    } as unknown as DrizzleDb;

    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
    );

    await expect(
      service.login({ email: 'laura@ejemplo.edu.co', password: 'Mala' }),
    ).rejects.toThrow(UnauthorizedException);

    await expect(
      service.login({
        email: 'laura@ejemplo.edu.co',
        password: 'ClaveCorrecta123!',
      }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('refresh detecta token revocado y revoca todas las sesiones del usuario', async () => {
    const revokedRecord = {
      token: {
        id: 'tok-1',
        userId: baseUser.id,
        tokenHash: hashOpaqueToken('token-viejo'),
        expiresAt: new Date(Date.now() + 60_000),
        revokedAt: new Date('2026-11-25T09:00:00Z'),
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

    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
    );

    await expect(
      service.refresh({ refreshToken: 'token-viejo' }),
    ).rejects.toThrow(UnauthorizedException);
    expect(updateSet).toHaveBeenCalledTimes(1);
    expect(updateWhere).toHaveBeenCalledTimes(1);
  });

  it('updateProfile valida que newPassword requiera currentPassword', async () => {
    const db = {} as unknown as DrizzleDb;
    const service = new AuthService(
      db,
      createJwtService(),
      createConfigService(),
    );

    await expect(
      service.updateProfile(baseUser.id, { newPassword: 'NuevaClave123!' }),
    ).rejects.toThrow(BadRequestException);
  });
});
