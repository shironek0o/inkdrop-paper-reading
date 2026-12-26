import { defineConfig } from '@playwright/test';
export default defineConfig({
    testDir: 'tests',
    testMatch: '**/*.spec.ts',
    workers: 2,
    fullyParallel: true,
    use: {
        viewport: { width: 1366, height: 768 },
        launchOptions: { executablePath: process.env.BROWSER_EXE },
        screenshot: 'only-on-failure',
    },
});
