import { defineConfig } from 'drizzle-kit';

export default defineConfig({
  dialect: 'sqlite', // для Postgres: dialect 'postgresql' и dbCredentials.url
  schema: './src/db/schema.ts',
  out: './drizzle',
});
