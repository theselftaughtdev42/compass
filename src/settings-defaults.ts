/** Settings shape and defaults, kept free of `obsidian` imports so the CLI can use them. */
export interface CompassSettings {
	/** Vault-relative folder containing main notes (those with Folgezettel IDs). Empty = vault root. */
	mainNotesFolder: string;
	/** Re-lint while the lint panel is open, instead of flagging its results as out of date. */
	autoRerunLint: boolean;
}

export const DEFAULT_SETTINGS: CompassSettings = {
	mainNotesFolder: '',
	autoRerunLint: false,
};
