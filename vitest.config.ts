import { defineConfig } from 'vitest/config';

export default defineConfig({
	resolve: {
		// `obsidian` ships only types; tests get the stand-ins in src/test-support. `/` is the project root.
		alias: { obsidian: '/src/test-support/obsidian.ts' },
	},
	test: {
		coverage: {
			provider: 'v8',
			include: ['src/**/*.ts'],
			exclude: ['src/**/*.test.ts', 'src/test-support/**'],
		},
	},
});
