import { ConflictException } from '@nestjs/common';
import { sql, type SQLWrapper } from 'drizzle-orm';
import type { DrizzleDb } from '../db/database.module';
import type { PageQuery } from './fleet.dto';

export type Transaction = Parameters<
  Parameters<DrizzleDb['transaction']>[0]
>[0];
export const offset = ({ page, limit }: PageQuery) => (page - 1) * limit;

export function paginated<T>(
  items: T[],
  total: number,
  { page, limit }: PageQuery,
) {
  return { items, total, page, limit };
}

export function search(column: SQLWrapper, q: string) {
  const literal = q.replace(/[\\%_]/g, '\\$&');
  return sql`${column} ILIKE ${'%' + literal + '%'}`;
}

export async function rejectDuplicate<T>(
  operation: () => Promise<T>,
  message: string,
): Promise<T> {
  try {
    return await operation();
  } catch (error) {
    const cause: unknown =
      error instanceof Error && error.cause ? error.cause : error;
    if (
      typeof cause === 'object' &&
      cause !== null &&
      'code' in cause &&
      cause.code === '23505'
    ) {
      throw new ConflictException(message);
    }
    throw error;
  }
}
