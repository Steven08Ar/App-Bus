import type { DrizzleDb } from '../db/database.module';
import { verifyPassword } from './password.util';
import { seedAdminFromEnv } from './seed-admin';

describe('seedAdminFromEnv', () => {
  it('falla si faltan variables de entorno del administrador', async () => {
    const db = {} as unknown as DrizzleDb;
    await expect(
      seedAdminFromEnv(db, {
        ADMIN_EMAIL: 'admin@ejemplo.edu.co',
      }),
    ).rejects.toThrow(/ADMIN_EMAIL, ADMIN_PASSWORD y ADMIN_NAME/);
  });

  it('crea o actualiza el usuario ADMIN con hash Argon2id', async () => {
    const returning = jest.fn().mockResolvedValue([
      {
        id: 'admin-1',
        email: 'admin@ejemplo.edu.co',
        name: 'Admin Principal',
        role: 'ADMIN',
      },
    ]);
    const onConflictDoUpdate = jest.fn().mockReturnValue({ returning });
    const values = jest.fn().mockReturnValue({ onConflictDoUpdate });
    const db = {
      insert: jest.fn().mockReturnValue({ values }),
    } as unknown as DrizzleDb;

    const res = await seedAdminFromEnv(db, {
      ADMIN_EMAIL: 'ADMIN@Ejemplo.edu.co',
      ADMIN_PASSWORD: 'ClaveAdminPrueba123!',
      ADMIN_NAME: 'Admin Principal',
    });

    expect(res.email).toBe('admin@ejemplo.edu.co');
    expect(res.role).toBe('ADMIN');

    const insertedCalls = values.mock.calls as Array<
      [{ email: string; passwordHash: string; role: string; active: boolean }]
    >;
    const inserted = insertedCalls[0]?.[0];
    expect(inserted?.email).toBe('admin@ejemplo.edu.co');
    expect(inserted?.role).toBe('ADMIN');
    expect(inserted?.active).toBe(true);
    await expect(
      verifyPassword(inserted?.passwordHash ?? '', 'ClaveAdminPrueba123!'),
    ).resolves.toBe(true);
  });
});
