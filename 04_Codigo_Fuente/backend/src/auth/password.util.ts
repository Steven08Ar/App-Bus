import * as crypto from 'node:crypto';
import * as argon2 from 'argon2';

/**
 * Parámetros explícitos de Argon2id (perfil mínimo recomendado por OWASP:
 * 19 MiB de memoria, 2 iteraciones, 1 hilo). Se fijan aquí para no depender
 * de los valores por defecto de la librería, que pueden cambiar entre versiones.
 * Los hashes guardan sus propios parámetros, así que subirlos más adelante no
 * invalida las contraseñas existentes.
 */
export const ARGON2_OPTIONS = {
  type: argon2.argon2id,
  memoryCost: 19456,
  timeCost: 2,
  parallelism: 1,
} as const;

export async function hashPassword(plainPassword: string): Promise<string> {
  return argon2.hash(plainPassword, ARGON2_OPTIONS);
}

export async function verifyPassword(
  hash: string,
  plainPassword: string,
): Promise<boolean> {
  try {
    return await argon2.verify(hash, plainPassword);
  } catch {
    return false;
  }
}

let dummyHashPromise: Promise<string> | undefined;

/**
 * Hash Argon2id de una contraseña aleatoria que nadie conoce. Se usa para que
 * el inicio de sesión con un correo inexistente cueste lo mismo que con uno
 * existente y no se pueda averiguar qué correos tienen cuenta midiendo tiempos.
 */
export function getDummyPasswordHash(): Promise<string> {
  dummyHashPromise ??= hashPassword(crypto.randomBytes(32).toString('hex'));
  return dummyHashPromise;
}

export function generateOpaqueToken(): string {
  return crypto.randomBytes(32).toString('hex');
}

export function hashOpaqueToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}
