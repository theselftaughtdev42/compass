/** Settings shape and defaults, kept free of `obsidian` imports so they stay pure and easy to test. */
import { DEFAULT_LINT_OPTIONS, LintOptions, TITLE_HEADING_MODES, TitleHeadingMode } from 'dotted-folgezettel';

/** The plugin's saved settings: the lint options (O1) plus how and where Compass lints. */
export interface CompassSettings extends LintOptions {
	/** Vault-relative folder containing main notes (those with Dotted Folgezettel IDs). `''` = not set (nothing is linted), `'/'` = vault root; see `NO_FOLDER` and `VAULT_ROOT` in utils/folder-path. */
	mainNotesFolder: string;
	/** Vault-relative folder containing sleeping notes, in its subfolders too. Takes the same special values. */
	sleepingFolder: string;
	/** Lint once the workspace is ready and after main note and setting changes, instead of only when asked. */
	autoLint: boolean;
	/** Show the vault's lint issue count in the status bar, on desktop while **Lint automatically** is on. */
	showInStatusBar: boolean;
}

export const DEFAULT_SETTINGS: CompassSettings = {
	mainNotesFolder: '',
	sleepingFolder: '',
	autoLint: true,
	showInStatusBar: true,
	...DEFAULT_LINT_OPTIONS,
};

/** The lint options in saved settings, each falling back to its default if missing or invalid. */
export function lintOptionsFrom(data: Partial<Record<keyof LintOptions, unknown>> | null | undefined): LintOptions {
	const { titleHeading, onlyCountH1Headings, allowIdInHeading } = data ?? {};
	return {
		titleHeading: TITLE_HEADING_MODES.includes(titleHeading as TitleHeadingMode)
			? (titleHeading as TitleHeadingMode)
			: DEFAULT_LINT_OPTIONS.titleHeading,
		onlyCountH1Headings:
			typeof onlyCountH1Headings === 'boolean' ? onlyCountH1Headings : DEFAULT_LINT_OPTIONS.onlyCountH1Headings,
		allowIdInHeading: typeof allowIdInHeading === 'boolean' ? allowIdInHeading : DEFAULT_LINT_OPTIONS.allowIdInHeading,
	};
}
