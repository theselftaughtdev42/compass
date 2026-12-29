import type { SimilarNotesDeps } from '../../similar-notes/similar-notes';

/** What Similar notes needs, for a test that says only what it is about. Every secret is there, no note is, and nothing is similar. */
export function similarNotesDeps(deps: Pick<SimilarNotesDeps, 'settings'> & Partial<SimilarNotesDeps>): SimilarNotesDeps {
	return {
		hasSecret: () => true,
		index: () => ({
			state: { kind: 'off' },
			skipped: [],
			outOfDate: 0,
			findSimilar: () => Promise.resolve({ ok: true, notes: [] }),
			tryAgain: () => undefined,
			trySkippedAgain: () => undefined,
		}),
		folders: () => '',
		key: () => 'pa-made-up',
		lintState: () => 'clean',
		noteKind: () => null,
		mainNoteNames: () => [],
		putToSleep: () => undefined,
		establish: () => undefined,
		...deps,
	};
}
