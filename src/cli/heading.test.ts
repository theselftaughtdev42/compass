import { describe, expect, it } from 'vitest';
import { firstHeading } from './heading';

describe('firstHeading', () => {
	it.each([
		['# Title', 'Title'],
		['### Deeper  ', 'Deeper'],
		['# Closed #', 'Closed'],
		['   # Indented', 'Indented'],
		['Intro\n\n## Later\n# Top', 'Later'],
		['---\ntitle: x\n---\n# After properties', 'After properties'],
		['```\n# In code\n```\n# Outside', 'Outside'],
		['~~~~\n# In code\n~~~\n# Still code\n~~~~\n# Outside', 'Outside'],
	])('%j → %s', (markdown, heading) => {
		expect(firstHeading(markdown)).toBe(heading);
	});

	it.each([[''], ['#tag'], ['#'], ['    # Indented code'], ['---\n# In properties\n---\n']])(
		'%j has no heading',
		(markdown) => {
			expect(firstHeading(markdown)).toBeNull();
		},
	);
});
