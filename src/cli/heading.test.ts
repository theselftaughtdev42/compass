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
		expect(firstHeading(markdown)?.text).toBe(heading);
	});

	it.each([
		['# One', 1],
		['## Two', 2],
		['###### Six', 6],
		['Intro\n\n## Later\n# Top', 2],
	])('%j is level %i', (markdown, level) => {
		expect(firstHeading(markdown)?.level).toBe(level);
	});

	it.each([[''], ['#tag'], ['#'], ['    # Indented code'], ['---\n# In properties\n---\n']])(
		'%j has no heading',
		(markdown) => {
			expect(firstHeading(markdown)).toBeNull();
		},
	);
});
