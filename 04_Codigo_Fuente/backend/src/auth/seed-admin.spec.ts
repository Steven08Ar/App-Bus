import type { DrizzleDb } from '../db/database.module';
import { verifyPassword } from './password.util';
import { seedAdminFromEnv } from './seed-admin';

describe('seedAdminFromEnv', () => {
  it('no crea ni modifica nada si ya existe un usuario ADMIN', async () => {
    const limit = jest.fn().mockResolvedValue([
      {
        id: 'admin-existente',
        email: 'otro-admin@ejemplo.edu.co',
        name: 'Admin Existente',
        role: 'ADMIN',
      },
    ]);
    const where = jest.fn().mockReturnValue({ limit });
    const from = jest.fn().mockReturnValue({ where });
    const insert = jest.fn();
    const db = {
      select: jest.fn().mockReturnValue({ from }),
      insert,
    } as unknown as DrizzleDb;

    const res = await seedAdminFromEnv(db, {});
    expect(res.created).toBe(false);
    expect(res.id).toBe('admin-existente');
    expect(insert).not.toHaveBeenCalled();
  });

  it('falla si no existe ADMIN y faltan variables de entorno', async () => {
    const limit = jest.fn().mockResolvedValue([]);
    const where = jest.fn().mockReturnValue({ limit });
    const from = jest.fn().mockReturnValue({ where });
    const db = {
      select: jest.fn().mockReturnValue({ from }),
    } as unknown as DrizzleDb;

    await expect(
      seedAdminFromEnv(db, {
        SEED_ADMIN_EMAIL: 'admin@ejemplo.edu.co',
      }),
    ).rejects.toThrow(
      /SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD y SEED_ADMIN_NAME/,
    );
  });

  it('crea el primer usuario ADMIN con hash Argon2id e isActive=true', async () => {
    const limit = jest.fn().mockResolvedValue([]);
    const where = jest.fn().mockReturnValue({ limit });
    const from = jest.fn().mockReturnValue({ where });

    const returning = jest.fn().mockResolvedValue([
      {
        id: 'admin-1',
        email: 'admin@ejemplo.edu.co',
        name: 'Admin Principal',
        role: 'ADMIN',
      },
    ]);
    const values = jest.fn().mockReturnValue({ returning });
    const db = {
      select: jest.fn().mockReturnValue({ from }),
      insert: jest.fn().mockReturnValue({ values }),
    } as unknown as DrizzleDb;

    const res = await seedAdminFromEnv(db, {
      SEED_ADMIN_EMAIL: 'ADMIN@Ejemplo.edu.co',
      SEED_ADMIN_PASSWORD: 'ClaveAdminPrueba123!',
      SEED_ADMIN_NAME: 'Admin Principal',
    });

    expect(res.created).toBe(true);
    expect(res.email).toBe('admin@ejemplo.edu.co');
    expect(res.role).toBe('ADMIN');

    const insertedCalls = values.mock.calls as Array<
      [{ email: string; passwordHash: string; role: string; isActive: boolean }]
    >;
    const inserted = insertedCalls[0]?.[0];
    expect(inserted?.email).toBe('admin@ejemplo.edu.co');
    expect(inserted?.role).toBe('ADMIN');
    expect(inserted?.isActive).toBe(true);
    await expect(
      verifyPassword(inserted?.passwordHash ?? '', 'ClaveAdminPrueba123!'),
    ).resolves.toBe(true);
  });
});
