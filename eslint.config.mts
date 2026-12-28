import obsidianmd from 'eslint-plugin-obsidianmd';
import sonarjs from 'eslint-plugin-sonarjs';
import globals from 'globals';
import { globalIgnores, defineConfig } from 'eslint/config';
import { DEFAULT_BRANDS } from 'eslint-plugin-obsidianmd/dist/lib/rules/ui/brands.js';

export default defineConfig(
	globalIgnores([
		'node_modules',
		'dist',
		'esbuild.config.mjs',
		'version-bump.mjs',
		'scripts',
		'versions.json',
		'main.js',
		'pnpm-lock.yaml',
		'tsconfig.json',
		'tests/e2e/tsconfig.json',
		'e2e-results',
		'.obsidian-cache',
		'coverage',
		'packages/*/coverage',
		'.stryker-tmp',
		'packages/*/.stryker-tmp',
		'reports',
		'packages/*/reports',
	]),
	{
		languageOptions: {
			globals: {
				...globals.browser,
			},
			parserOptions: {
				projectService: {
					allowDefaultProject: [
						'eslint.config.mts',
						'vitest.config.ts',
						'stryker.config.mjs',
						'packages/core/vitest.config.ts',
						'packages/core/stryker.config.mjs',
					],
				},
				tsconfigRootDir: import.meta.dirname,
			},
		},
	},
	...obsidianmd.configs.recommended,
	{
		// SonarCloud's own rules for issues that have failed its check on a pull request, so they show up here first.
		// Add others by name as they come up.
		files: ['**/*.ts'],
		plugins: { sonarjs },
		rules: {
			'sonarjs/no-alphabetical-sort': 'error',
			'sonarjs/no-os-command-from-path': 'error',
			'sonarjs/reduce-initial-value': 'error',
		},
	},
	{
		rules: {
			// Keep the plugin's own name capitalized in UI text, e.g. "Toggle Compass panel",
			// the spec's rule IDs (N1–N5, C1–C3, O1) as written, and the main notes folder placeholder,
			// which is a literal folder name.
			'obsidianmd/ui/sentence-case': [
				'warn',
				{
					enforceCamelCaseLower: true,
					brands: [...DEFAULT_BRANDS, 'Compass'],
					ignoreWords: ['N1', 'N2', 'N3', 'N4', 'N5', 'C1', 'C2', 'C3', 'O1'],
					ignoreRegex: ['^main$'],
				},
			],
			// Plugin review can't resolve the types of Obsidian's `moment`, so anything built on it
			// reads as `any` and fails the no-unsafe-* rules there, though it passes here.
			// The plugin uses the standard only through its package entry, never by a path into packages/core.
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
					patterns: [
						{
							group: ['**/packages/core', '**/packages/core/**', 'dotted-folgezettel/**'],
							message: "Import the standard from 'dotted-folgezettel', its package entry.",
						},
					],
				},
			],
			// Compass reads only the main notes folder, the Sleeping folder and its own index folder. Listing every file in the vault gets flagged
			// in plugin review as vault enumeration: walk the folder with `Vault.recurseChildren`.
			'no-restricted-syntax': [
				'error',
				{
					selector:
						'MemberExpression[property.name=/^(getFiles|getMarkdownFiles|getAllLoadedFiles|getAllFolders)$/]',
					message:
						'Don\'t enumerate the whole vault. Walk the main notes folder or the Sleeping folder with Vault.recurseChildren instead.',
				},
			],
		},
	},
	{
		// The standard says nothing about Obsidian, so its package never imports it.
		files: ['packages/core/**/*.ts'],
		rules: {
			'no-restricted-imports': [
				'error',
				{
					paths: [{ name: 'obsidian', message: 'The Dotted Folgezettel standard has no Obsidian dependency.' }],
				},
			],
		},
	},
	{
		// Tests run in Node under vitest, never bundled into the plugin.
		files: ['src/**/*.test.ts', 'packages/core/test/**/*.ts'],
		rules: {
			'obsidianmd/no-nodejs-modules': 'off',
			// Node has no `window`, so tests stand one in with the (fake) global timers.
			'obsidianmd/prefer-window-timers': 'off',
		},
	},
	{
		// The standard's tests import it by its own package name, as a consumer would; vitest resolves it by alias.
		files: ['packages/core/test/**/*.ts'],
		rules: { 'import/no-extraneous-dependencies': 'off' },
	},
	{
		// e2e tests run in Node and drive a real Obsidian through Playwright; they are never bundled.
		files: ['tests/e2e/**/*.ts'],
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
		files: ['src/**/*.test.ts', 'src/tests/**/*.ts', 'packages/core/test/**/*.ts'],
		rules: {
			'obsidianmd/prefer-create-el': 'off',
			'obsidianmd/prefer-window-timers': 'off',
		},
	},
	{
		// Tests sort only to compare lists, where any fixed order does.
		files: ['**/*.test.ts', 'packages/core/test/**/*.ts', 'tests/e2e/**/*.ts'],
		rules: { 'sonarjs/no-alphabetical-sort': 'off' },
	},
);
