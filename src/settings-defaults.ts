/** Settings shape and defaults, kept free of `obsidian` imports so they stay pure and easy to test. */
import { DEFAULT_LINT_OPTIONS, LintOptions, TITLE_HEADING_MODES, TitleHeadingMode } from 'dotted-folgezettel';
import type { SimilarNotesSettings } from './similar-notes/similar-notes';

/** The plugin's saved settings: the lint options (O1), how and where Compass lints, and the Similar notes settings. */
export interface CompassSettings extends LintOptions, SimilarNotesSettings {
	/** Vault-relative folder containing main notes (those with Dotted Folgezettel IDs). `''` = not set (nothing is linted), `'/'` = vault root; see `NO_FOLDER` and `VAULT_ROOT` in utils/folder-path. */
	mainNotesFolder: string;
	/** Vault-relative folder containing sleeping notes, in its subfolders too. Takes the same special values. */
	sleepingFolder: string;
	/** Show the vault's lint issue count in the status bar, on desktop. */
	showInStatusBar: boolean;
}

export const DEFAULT_SETTINGS: CompassSettings = {
	mainNotesFolder: '',
	sleepingFolder: '',
	showInStatusBar: true,
	similarNotes: false,
	voyageKeySecret: '',
	...DEFAULT_LINT_OPTIONS,
};

export function isTitleHeadingMode(value: unknown): value is TitleHeadingMode {
	return TITLE_HEADING_MODES.includes(value as TitleHeadingMode);
}

/** The lint options in saved settings, each falling back to its default if missing or invalid. */
export function lintOptionsFrom(data: Partial<Record<keyof LintOptions, unknown>> | null | undefined): LintOptions {
	const { titleHeading, onlyCountH1Headings, allowIdInHeading } = data ?? {};
	return {
		titleHeading: isTitleHeadingMode(titleHeading) ? titleHeading : DEFAULT_LINT_OPTIONS.titleHeading,
		onlyCountH1Headings:
			typeof onlyCountH1Headings === 'boolean' ? onlyCountH1Headings : DEFAULT_LINT_OPTIONS.onlyCountH1Headings,
		allowIdInHeading: typeof allowIdInHeading === 'boolean' ? allowIdInHeading : DEFAULT_LINT_OPTIONS.allowIdInHeading,
	};
}
