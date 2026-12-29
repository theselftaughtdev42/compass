import { availableParallelism } from 'node:os';
import { defineConfig } from '@playwright/test';

// Each test has its own Obsidian, vault and fake Voyage. Where the harness also starts a virtual display for each
// one, they can run side by side. On a shared screen they would take each other's focus, so there they take turns.
// At most 4, as each is a whole desktop app and a container may have many cores but little memory.
const ownDisplays = process.platform === 'linux' && !process.env.DISPLAY;

export default defineConfig({
	testDir: '.',
	testMatch: '**/*.e2e.ts',
	outputDir: '../../e2e-results/test-output',
	globalSetup: './support/global-setup.ts',
	fullyParallel: true,
	workers: ownDisplays ? Math.min(4, availableParallelism()) : 1,
	// Startup may take up to STARTUP_TIMEOUT_MS (support/obsidian.ts) of this: keep this well above it.
	timeout: 120_000,
	expect: { timeout: 15_000 },
	reporter: [['list'], ['html', { outputFolder: '../../e2e-results/report', open: 'never' }]],
});
