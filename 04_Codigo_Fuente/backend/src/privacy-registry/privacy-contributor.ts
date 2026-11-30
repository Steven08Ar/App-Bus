import type { DrizzleDb } from '../db/database.module';

/** Transacción de Drizzle que reciben los contribuyentes durante una supresión. */
export type DrizzleTx = Parameters<Parameters<DrizzleDb['transaction']>[0]>[0];

/**
 * Contrato que cumple cada módulo que guarda datos personales (abordajes,
 * viajes, posiciones, etc.) para que la privacidad se aplique a todo el sistema
 * sin que el módulo de privacidad conozca sus tablas.
 *
 * - El módulo de privacidad llama a exportUserData al exportar los datos de una
 *   persona (GET /me/privacy/export).
 * - Llama a anonymizeUser DENTRO de la transacción de supresión
 *   (POST /me/privacy/delete): el contribuyente debe desvincular a la persona
 *   de sus filas (por ejemplo, poner su id a NULL) usando la `tx` recibida.
 * - La tarea diaria de retención llama a purgeExpired para borrar o anonimizar
 *   lo que superó su plazo (variables RETENTION_*_DAYS).
 */
export interface PrivacyContributor {
  /** Nombre de la sección en la exportación, por ejemplo 'boardings'. Único. */
  readonly key: string;

  /**
   * Datos propios de la persona para la exportación. Nunca debe incluir datos ni
   * identificadores de terceros (otros pasajeros, el conductor, etc.).
   */
  exportUserData(userId: string): Promise<unknown>;

  /** Desvincula o anonimiza los datos de la persona usando la transacción recibida. */
  anonymizeUser(userId: string, tx: DrizzleTx): Promise<void>;

  /** Borra o anonimiza lo vencido según su plazo de retención. Devuelve las filas afectadas. */
  purgeExpired(now: Date): Promise<number>;
}
