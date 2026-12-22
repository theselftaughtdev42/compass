// Mutation testing: `pnpm run mutation`. See CONTRIBUTING.md → Tests and CI.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
	// Named explicitly: pnpm's layout hides them from Stryker's default '@stryker-mutator/*' lookup.
	plugins: ['@stryker-mutator/vitest-runner', '@stryker-mutator/typescript-checker'],
	testRunner: 'vitest',
	vitest: { configFile: 'vitest.config.ts' },
	checkers: ['typescript'],
	tsconfigFile: 'tsconfig.json',
	// The logic only: rules, lint logic, new-note plan and utils. UI, commands, plugin entry and settings are left out.
	mutate: [
		'src/rules/**/*.ts',
		'src/compass-rules/**/*.ts',
		'src/lint/**/*.ts',
		'src/create/new-note-plan.ts',
		'src/utils/**/*.ts',
		'!src/**/*.test.ts',
	],
	// Copy only what the unit tests need (they read spec examples from docs/spec) into Stryker's sandbox; node_modules is linked, not copied.
	ignorePatterns: ['/*', '!/src', '!/package.json', '!/tsconfig.json', '!/vitest.config.ts', '!/docs', '/docs/*', '!/docs/spec'],
	reporters: ['clear-text', 'html', 'progress'],
	htmlReporter: { fileName: 'reports/mutation/index.html' },
	thresholds: { high: 80, low: 60, break: null },
};
