import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: {
		// `obsidian` ships only types; tests get the stand-ins in src/tests/support. `/` is the project root.
		alias: { obsidian: '/src/tests/support/obsidian.ts' },
	},
	test: {
		// The plugin's tests, then the standard's, which have their own config in packages/core.
		projects: [{ extends: true, test: { name: 'compass', include: ['src/**/*.test.ts'] } }, 'packages/core'],
		// A mutation run that fails leaves its sandbox, a copy of the tests, in .stryker-tmp.
		exclude: [...configDefaults.exclude, '.stryker-tmp/**'],
		coverage: {
			provider: 'v8',
			include: ['src/**/*.ts', 'packages/core/src/**/*.ts'],
			exclude: ['src/**/*.test.ts', 'src/tests/**'],
		},
	},
});
