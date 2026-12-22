import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: {
		// `obsidian` ships only types; tests get the stand-ins in src/tests/support. `/` is the project root.
		alias: { obsidian: '/src/tests/support/obsidian.ts' },
	},
	test: {
		// A mutation run that fails leaves its sandbox, a copy of the tests, in .stryker-tmp.
		exclude: [...configDefaults.exclude, '.stryker-tmp/**'],
		coverage: {
			provider: 'v8',
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.test.ts', 'src/tests/**'],
		},
	},
});
