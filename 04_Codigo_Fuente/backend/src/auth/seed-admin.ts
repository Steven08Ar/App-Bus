import { eq } from 'drizzle-orm';
import { DrizzleDb } from '../db/database.module';
import { users } from '../db/schema';
import { hashPassword } from './password.util';

export interface SeedAdminResult {
  created: boolean;
  id: string;
  email: string;
  name: string;
  role: 'USUARIO' | 'ADMIN' | 'BUS';
}

export async function seedAdminFromEnv(
  db: DrizzleDb,
  env: Record<string, string | undefined>,
): Promise<SeedAdminResult> {
  const [existingAdmin] = await db
    .select({
      id: users.id,
      email: users.email,
      name: users.name,
      role: users.role,
    })
    .from(users)
    .where(eq(users.role, 'ADMIN'))
    .limit(1);

  if (existingAdmin) {
    return {
      created: false,
      ...existingAdmin,
    };
  }

  const rawEmail = (env.SEED_ADMIN_EMAIL ?? env.ADMIN_EMAIL)?.trim();
  const rawPassword = env.SEED_ADMIN_PASSWORD ?? env.ADMIN_PASSWORD;
  const rawName = (env.SEED_ADMIN_NAME ?? env.ADMIN_NAME)?.trim();

  if (!rawEmail || !rawPassword || !rawName) {
    throw new Error(
      'Faltan variables de entorno requeridas para la semilla: SEED_ADMIN_EMAIL, SEED_ADMIN_PASSWORD y SEED_ADMIN_NAME.',
    );
  }

  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
    throw new Error('SEED_ADMIN_EMAIL no tiene un formato de correo válido.');
  }
  if (rawPassword.length < 12) {
    throw new Error('SEED_ADMIN_PASSWORD debe tener al menos 12 caracteres.');
  }
  if (rawName.length < 2) {
    throw new Error('SEED_ADMIN_NAME debe tener al menos 2 caracteres.');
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
      isActive: true,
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

  return {
    created: true,
    ...admin,
  };
}
