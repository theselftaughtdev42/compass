import { defineConfig } from '@playwright/test';

// Each test launches its own Obsidian, so run them one at a time.
export default defineConfig({
	testDir: '.',
	testMatch: '**/*.e2e.ts',
	outputDir: '../e2e-results/test-output',
	workers: 1,
	timeout: 120_000,
	expect: { timeout: 15_000 },
	reporter: [['list'], ['html', { outputFolder: '../e2e-results/report', open: 'never' }]],
});
