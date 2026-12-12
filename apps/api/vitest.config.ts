import { defineConfig } from 'vitest/config';

const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://mesaqr:mesaqr@localhost:5432/mesaqr_test';

export default defineConfig({
  test: {
    env: { DATABASE_URL: TEST_DB, JWT_SECRET: 'test-secret', UPLOADS_DIR: '/tmp/mesaqr-test-uploads', RATE_LIMIT: '0', SERVE_WEB: '0', PLATFORM_ADMIN_EMAILS: 'plataforma-admin@test.com' },
    globalSetup: ['./test/global-setup.ts'],
    fileParallelism: false,
    testTimeout: 20_000,
  },
});
