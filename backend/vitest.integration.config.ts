import { defineConfig } from 'vitest/config';
import path from 'node:path';

/** Tests against a real, migrated Postgres named by TEST_DATABASE_URL. Never point it at data you keep. */
export default defineConfig({
  test: {
    environment: 'node',
    include: ['src/**/*.itest.ts'],
    fileParallelism: false,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
});
