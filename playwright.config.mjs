import { defineConfig } from '@playwright/test';

export default defineConfig({
    testDir: './tests/e2e',
    testMatch: '**/*.spec.mjs',
    timeout: 90_000,
    expect: {
        timeout: 20_000
    },
    retries: 0,
    workers: 1,
    reporter: [['list']],
    use: {
        headless: true,
        viewport: { width: 1280, height: 900 }
    }
});
