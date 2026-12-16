import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    // Windows CI runners experience multi-second FlushFileBuffers (fsyncSync) and
    // Defender I/O spikes when heavy filesystem suites run concurrently across workers.
    testTimeout: process.platform === 'win32' ? 30_000 : 15_000,
    hookTimeout: process.platform === 'win32' ? 30_000 : 15_000,
    include: ['packages/runtime/test/**/*.test.ts', 'packages/kernel/test/**/*.test.ts'],
    setupFiles: ['packages/runtime/test/setup-state-home.ts'],
  },
});
