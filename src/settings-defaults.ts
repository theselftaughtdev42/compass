/** Settings shape and defaults, kept free of `obsidian` imports so they stay pure and easy to test. */
import { LintOptions, TITLE_HEADING_MODES, TitleHeadingMode } from './rules/title-heading';

export interface CompassSettings {
	/** Vault-relative folder containing main notes (those with Dotted Folgezettel IDs). `''` = not set (nothing is linted), `'/'` = vault root; see `NO_FOLDER` and `VAULT_ROOT` in utils/folder-path. */
	mainNotesFolder: string;
	/** Lint once the workspace is ready and after main note and setting changes, instead of only when asked. */
	autoLint: boolean;
	/** Show the vault's lint issue count in the status bar, on desktop while **Lint automatically** is on. */
	showInStatusBar: boolean;
	/** How the optional title heading check runs (O1). */
	titleHeading: TitleHeadingMode;
	/** Count a main note's first heading only if it is a `#` heading (O1). */
	onlyCountH1Headings: boolean;
	/** Accept a main note heading that includes the note's ID, e.g. `# 3a-Title` (O1). */
	allowIdInHeading: boolean;
}

export const DEFAULT_SETTINGS: CompassSettings = {
	mainNotesFolder: '',
	autoLint: true,
	showInStatusBar: true,
	titleHeading: 'off',
	onlyCountH1Headings: true,
	allowIdInHeading: false,
};

/** The lint options in saved settings, each falling back to its default if missing or invalid. */
export function lintOptionsFrom(data: Partial<Record<keyof LintOptions, unknown>> | null | undefined): LintOptions {
	const mode = data?.titleHeading;
	return {
		titleHeading: TITLE_HEADING_MODES.includes(mode as TitleHeadingMode)
			? (mode as TitleHeadingMode)
			: DEFAULT_SETTINGS.titleHeading,
		onlyCountH1Headings: data?.onlyCountH1Headings !== false,
		allowIdInHeading: data?.allowIdInHeading === true,
	};
}
