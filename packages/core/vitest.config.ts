import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: {
		// Tests import the package by its name, as any consumer would.
		alias: { 'dotted-folgezettel': new URL('./src/index.ts', import.meta.url).pathname },
	},
	test: {
		name: 'dotted-folgezettel',
		include: ['test/**/*.test.ts'],
		// A mutation run that fails leaves its sandbox, a copy of the tests, in .stryker-tmp.
		exclude: [...configDefaults.exclude, '.stryker-tmp/**'],
	},
});
