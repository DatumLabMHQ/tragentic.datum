import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    environment: 'node',
    // The tests share one process-wide lock and one database handle, so they run in a single thread.
    pool: 'forks',
    fileParallelism: false,
    testTimeout: 15_000,
  },
});
