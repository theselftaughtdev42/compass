import { defineConfig } from '@playwright/test';

// Each test launches its own Obsidian, so run them one at a time.
export default defineConfig({
	testDir: '.',
	testMatch: '**/*.e2e.ts',
	outputDir: '../../e2e-results/test-output',
	globalSetup: './support/global-setup.ts',
	workers: 1,
	// Startup may take up to STARTUP_TIMEOUT_MS (support/obsidian.ts) of this: keep this well above it.
	timeout: 120_000,
	expect: { timeout: 15_000 },
	reporter: [['list'], ['html', { outputFolder: '../../e2e-results/report', open: 'never' }]],
});
