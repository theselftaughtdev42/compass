// Mutation testing for the standard: `pnpm run mutation` here, or from the repo root for both packages.
// See CONTRIBUTING.md → Tests and CI.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
	// Named explicitly: pnpm's layout hides them from Stryker's default '@stryker-mutator/*' lookup.
	plugins: ['@stryker-mutator/vitest-runner', '@stryker-mutator/typescript-checker'],
	testRunner: 'vitest',
	vitest: { configFile: 'vitest.config.ts' },
	checkers: ['typescript'],
	tsconfigFile: 'tsconfig.json',
	mutate: ['src/**/*.ts', '!src/index.ts'],
	// The tests read the spec and its examples, so the sandbox needs spec/ too; node_modules is linked, not copied.
	ignorePatterns: ['/*', '!/src', '!/test', '!/spec', '!/package.json', '!/tsconfig.json', '!/vitest.config.ts'],
	reporters: ['clear-text', 'html', 'progress'],
	htmlReporter: { fileName: 'reports/mutation/index.html' },
	thresholds: { high: 80, low: 60, break: null },
};
