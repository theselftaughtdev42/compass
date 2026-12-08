/** Settings shape and defaults, kept free of `obsidian` imports so the CLI can use them. */
export interface CompassSettings {
	/** Vault-relative folder containing main notes (those with Folgezettel IDs). Empty = vault root. */
	mainNotesFolder: string;
	/** Re-lint while the lint panel is open, instead of flagging its results as out of date. */
	autoRerunLint: boolean;
	/** Accept a main note heading that includes the note's ID, e.g. `# 3a-Title` (N8). */
	allowIdInHeading: boolean;
}

export const DEFAULT_SETTINGS: CompassSettings = {
	mainNotesFolder: '',
	autoRerunLint: false,
	allowIdInHeading: false,
};
