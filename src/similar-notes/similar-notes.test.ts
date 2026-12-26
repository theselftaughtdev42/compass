import { describe, expect, it, vi } from 'vitest';
import { SimilarNotes } from './similar-notes';

/** Similar notes over settings and secrets the test can change. */
function setup({ similarNotes = false, voyageKeySecret = '', secrets = [] as string[] } = {}) {
	const settings = { similarNotes, voyageKeySecret };
	const similar = new SimilarNotes({ settings: () => settings, hasSecret: (name) => secrets.includes(name) });
	const listener = vi.fn();
	const stop = similar.onStateChange(listener);
	return { settings, secrets, similar, listener, stop };
}

describe('SimilarNotes', () => {
	it('is off until turned on, even with a key', () => {
		expect(setup().similar.state).toBe('off');
		expect(setup({ voyageKeySecret: 'voyage', secrets: ['voyage'] }).similar.state).toBe('off');
	});

	it('needs a key when none is chosen, or the chosen one is not on this device', () => {
		expect(setup({ similarNotes: true, secrets: ['other'] }).similar.state).toBe('needs-key');
		expect(setup({ similarNotes: true, voyageKeySecret: 'voyage', secrets: ['other'] }).similar.state).toBe('needs-key');
	});

	it('has a key once the chosen secret exists', () => {
		expect(setup({ similarNotes: true, voyageKeySecret: 'voyage', secrets: ['voyage'] }).similar.state).toBe('has-key');
	});

	it('tells listeners when the state changes, and only then', () => {
		const { settings, secrets, similar, listener, stop } = setup();
		similar.refresh();
		expect(listener).not.toHaveBeenCalled();
		settings.similarNotes = true;
		similar.refresh();
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(1);
		settings.voyageKeySecret = 'voyage';
		secrets.push('voyage');
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(2);
		stop();
		settings.similarNotes = false;
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(2);
	});

	it('names the chosen key while this device lacks it, on or off', () => {
		expect(setup({ similarNotes: true }).similar.missingKey).toBe('');
		expect(setup({ voyageKeySecret: 'voyage', secrets: ['voyage'] }).similar.missingKey).toBe('');
		for (const similarNotes of [false, true]) {
			expect(setup({ similarNotes, voyageKeySecret: 'voyage' }).similar.missingKey).toBe('voyage');
		}
	});

	it('tells listeners when the missing key changes but the state does not', () => {
		const { settings, secrets, similar, listener } = setup({ voyageKeySecret: 'voyage' });
		similar.refresh();
		expect(listener).not.toHaveBeenCalled();
		settings.voyageKeySecret = 'other';
		similar.refresh();
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(1);
		secrets.push('other');
		similar.refresh();
		expect(listener).toHaveBeenCalledTimes(2);
	});

	it('says nothing about the state it starts in', () => {
		const { similar, listener } = setup({ similarNotes: true });
		similar.refresh();
		expect(listener).not.toHaveBeenCalled();
	});
});
