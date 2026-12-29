import { describe, expect, it } from 'vitest';
import { errorMessage } from './error-message';

describe('errorMessage', () => {
	it('is the message of an error', () => {
		expect(errorMessage(new Error('No room'))).toBe('No room');
	});

	it('is anything else thrown, as text', () => {
		expect(errorMessage('No room')).toBe('No room');
	});
});
