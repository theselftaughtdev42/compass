/** The Similar notes feature's state, kept free of `obsidian` imports so it can be tested. */

/**
 * What the feature can do now:
 * - `off`: the user hasn't turned it on, so nothing about it is shown outside settings;
 * - `needs-key`: no Voyage key is chosen, or the chosen one isn't in this device's secret storage;
 * - `has-key`: it is on and has a key.
 */
export type SimilarNotesState = 'off' | 'needs-key' | 'has-key';

/** The settings the feature reads. */
export interface SimilarNotesSettings {
	/** Whether the user has turned the feature on. */
	similarNotes: boolean;
	/** The name in Obsidian's secret storage of the user's Voyage key, never the key itself. `''` = none chosen. */
	voyageKeySecret: string;
}

/** What the feature needs from the plugin. */
export interface SimilarNotesDeps {
	/** The settings, as they are now. */
	settings(): SimilarNotesSettings;
	/** Whether this device's secret storage holds a secret called `name`. */
	hasSecret(name: string): boolean;
}

/** Holds the feature's state, which the Compass panel draws without keeping any of it. */
export class SimilarNotes {
	private readonly listeners = new Set<() => void>();
	/** The state {@link listeners} were last told of. */
	private toldState: SimilarNotesState;
	/** The missing key {@link listeners} were last told of. */
	private toldMissingKey: string;

	constructor(private readonly deps: SimilarNotesDeps) {
		this.toldState = this.state;
		this.toldMissingKey = this.missingKey;
	}

	get state(): SimilarNotesState {
		const { similarNotes, voyageKeySecret } = this.deps.settings();
		if (!similarNotes) return 'off';
		return voyageKeySecret !== '' && this.missingKey === '' ? 'has-key' : 'needs-key';
	}

	/**
	 * The name of the chosen key if this device doesn't have it, such as when the settings were synced from
	 * another device, else `''`. Known even while the feature is off, as the settings tab shows it then too.
	 */
	get missingKey(): string {
		const { voyageKeySecret } = this.deps.settings();
		return voyageKeySecret === '' || this.deps.hasSecret(voyageKeySecret) ? '' : voyageKeySecret;
	}

	/** Calls `listener` whenever {@link state} or {@link missingKey} changes. Returns a function that stops it. */
	onStateChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Takes note that settings or secrets may have changed. */
	refresh(): void {
		const { state, missingKey } = this;
		if (state === this.toldState && missingKey === this.toldMissingKey) return;
		this.toldState = state;
		this.toldMissingKey = missingKey;
		for (const listener of this.listeners) listener();
	}
}
