import { DrizzleDb } from '../db/database.module';
import { users } from '../db/schema';
import { hashPassword } from './password.util';

export interface SeedAdminResult {
  id: string;
  email: string;
  name: string;
  role: 'USUARIO' | 'ADMIN' | 'BUS';
}

export async function seedAdminFromEnv(
  db: DrizzleDb,
  env: Record<string, string | undefined>,
): Promise<SeedAdminResult> {
  const rawEmail = env.ADMIN_EMAIL?.trim();
  const rawPassword = env.ADMIN_PASSWORD;
  const rawName = env.ADMIN_NAME?.trim();

  if (!rawEmail || !rawPassword || !rawName) {
    throw new Error(
      'Faltan variables de entorno requeridas para la semilla: ADMIN_EMAIL, ADMIN_PASSWORD y ADMIN_NAME.',
    );
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    throw new Error('ADMIN_EMAIL no tiene un formato de correo válido.');
  }
  if (rawPassword.length < 8) {
    throw new Error('ADMIN_PASSWORD debe tener al menos 8 caracteres.');
  }
  if (rawName.length < 2) {
    throw new Error('ADMIN_NAME debe tener al menos 2 caracteres.');
  }

  const email = rawEmail.toLowerCase();
  const passwordHash = await hashPassword(rawPassword);

  const [admin] = await db
    .insert(users)
    .values({
      name: rawName,
      email,
      passwordHash,
      role: 'ADMIN',
      active: true,
    })
    .onConflictDoUpdate({
      target: users.email,
      set: {
        name: rawName,
        passwordHash,
        role: 'ADMIN',
        active: true,
        updatedAt: new Date(),
      },
    })
    .returning({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
    });

  if (!admin) {
    throw new Error('No fue posible sembrar el usuario administrador.');
  }

  return admin;
}
