import obsidianmd from 'eslint-plugin-obsidianmd';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';
import { DEFAULT_BRANDS } from 'eslint-plugin-obsidianmd/dist/lib/rules/ui/brands.js';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'versions.json',
		'main.js',
		'package.json',
		'package-lock.json',
		'tsconfig.json',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'manifest.json'],
				},
				tsconfigRootDir: import.meta.dirname,
				extraFileExtensions: ['.json'],
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		rules: {
			// Keep the plugin's own name capitalized in UI text, e.g. "Toggle Compass panel",
			// the spec's rule IDs (N1–N7, O1) as written, and the main notes folder placeholder,
			// which is a literal folder name.
			'obsidianmd/ui/sentence-case': [
				'warn',
				{
					enforceCamelCaseLower: true,
					brands: [...DEFAULT_BRANDS, 'Compass'],
					ignoreWords: ['N1', 'N2', 'N3', 'N4', 'N5', 'N6', 'N7', 'O1'],
					ignoreRegex: ['^main$'],
				},
			],
		},
	},
	{
		// Node command-line tools (npm run lint:notes / lint:note), never bundled into the plugin.
		files: ['src/cli/**/*.ts'],
		languageOptions: { globals: { ...globals.node } },
		rules: {
			'no-console': 'off',
			'obsidianmd/rule-custom-message': 'off',
			'obsidianmd/no-nodejs-modules': 'off',
			'obsidianmd/hardcoded-config-path': 'off',
		},
	},
	{
		// Tests run in Node under vitest, never bundled into the plugin.
		files: ['src/**/*.test.ts'],
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
			// Node has no `window`, so tests stand one in with the (fake) global timers.
			'obsidianmd/prefer-window-timers': 'off',
		},
	},
);
