// Mutation testing: `pnpm run mutation`. See CONTRIBUTING.md → Tests and CI.
/** @type {import('@stryker-mutator/api/core').PartialStrykerOptions} */
export default {
	// Named explicitly: pnpm's layout hides them from Stryker's default '@stryker-mutator/*' lookup.
	plugins: ['@stryker-mutator/vitest-runner', '@stryker-mutator/typescript-checker'],
	testRunner: 'vitest',
	vitest: { configFile: 'vitest.config.ts' },
	checkers: ['typescript'],
	tsconfigFile: 'tsconfig.json',
	// The plugin's logic only: Compass rules, lint logic, new-note content and utils. UI, commands, plugin entry and
	// settings are left out. The standard has its own config in packages/core; `pnpm run mutation` runs both.
	mutate: [
		'src/compass-rules/**/*.ts',
		'src/lint/**/*.ts',
		'src/create/new-note-content.ts',
		'src/utils/**/*.ts',
		'!src/**/*.test.ts',
	],
	// Copy only what the unit tests need into Stryker's sandbox: they read the Compass rules and examples from docs/spec,
	// and the root vitest config names packages/core as a project. node_modules is linked, not copied.
	ignorePatterns: [
		'/*',
		'!/src',
		'!/packages',
		'!/package.json',
		'!/tsconfig.json',
		'!/vitest.config.ts',
		'!/docs',
		'/docs/*',
		'!/docs/spec',
	],
	reporters: ['clear-text', 'html', 'progress'],
	htmlReporter: { fileName: 'reports/mutation/index.html' },
	thresholds: { high: 80, low: 60, break: null },
};
