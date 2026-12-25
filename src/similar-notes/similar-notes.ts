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

	constructor(private readonly deps: SimilarNotesDeps) {
		this.toldState = this.state;
	}

	get state(): SimilarNotesState {
		const { similarNotes, voyageKeySecret } = this.deps.settings();
		if (!similarNotes) return 'off';
		return voyageKeySecret !== '' && this.deps.hasSecret(voyageKeySecret) ? 'has-key' : 'needs-key';
	}

	/** Calls `listener` whenever {@link state} changes. Returns a function that stops it. */
	onStateChange(listener: () => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Takes note that settings or secrets may have changed. */
	refresh(): void {
		const { state } = this;
		if (state === this.toldState) return;
		this.toldState = state;
		for (const listener of this.listeners) listener();
	}
}
