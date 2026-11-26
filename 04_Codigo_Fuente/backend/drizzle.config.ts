import { defineConfig } from 'drizzle-kit';
import { loadLocalEnv } from './src/cli/load-env';

loadLocalEnv();

export default defineConfig({
  schema: './src/db/schema/index.ts',
  out: './drizzle',
  dialect: 'postgresql',
  dbCredentials: {
    url: process.env.DATABASE_URL ?? '',
  },
  strict: true,
  verbose: true,
});
