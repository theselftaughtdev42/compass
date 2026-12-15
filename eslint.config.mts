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
		'pnpm-lock.yaml',
		'tsconfig.json',
		'e2e/tsconfig.json',
		'e2e-results',
		'.obsidian-cache',
		'coverage',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: ['eslint.config.mts', 'vitest.config.ts', 'manifest.json'],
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
			// Plugin review can't resolve the types of Obsidian's `moment`, so anything built on it
			// reads as `any` and fails the no-unsafe-* rules there, though it passes here.
			'no-restricted-imports': [
				'error',
				{
					paths: [
						{
							name: 'obsidian',
							importNames: ['moment'],
							message: 'Plugin review sees moment as `any`. Format dates with Intl instead.',
						},
					],
				},
			],
			// Compass reads only the main notes folder. Listing every file in the vault gets flagged
			// in plugin review as vault enumeration: walk the folder with `Vault.recurseChildren`.
			'no-restricted-syntax': [
				'error',
				{
					selector:
						'MemberExpression[property.name=/^(getFiles|getMarkdownFiles|getAllLoadedFiles|getAllFolders)$/]',
					message:
						'Don\'t enumerate the whole vault. Walk the main notes folder with Vault.recurseChildren instead.',
				},
			],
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
	{
		// e2e tests run in Node and drive a real Obsidian through Playwright; they are never bundled.
		files: ['e2e/**/*.ts'],
		languageOptions: { globals: { ...globals.node } },
		rules: {
			'no-console': 'off',
			'obsidianmd/rule-custom-message': 'off',
			'no-restricted-globals': 'off',
			'obsidianmd/hardcoded-config-path': 'off',
			'obsidianmd/no-nodejs-modules': 'off',
			'obsidianmd/prefer-window-timers': 'off',
			'obsidianmd/ui/sentence-case': 'off',
		},
	},
	{
		// Unit tests and their stand-ins build a test DOM and fake Obsidian; they are never bundled.
		files: ['src/**/*.test.ts', 'src/test-support/**/*.ts'],
		rules: {
			'obsidianmd/prefer-create-el': 'off',
			'obsidianmd/prefer-window-timers': 'off',
		},
	},
);
