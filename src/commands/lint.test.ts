import { describe, expect, it, vi } from 'vitest';
import type CompassPlugin from '../main';
import { openCompassPanel, toggleCompassPanel } from './lint';

// The real view builds Obsidian UI; these tests only need to tell it apart.
vi.mock('../ui/compass-view', () => ({ COMPASS_VIEW_TYPE: 'compass', CompassView: class {} }));
vi.mock('../ui/status-bar', () => ({ addStatusBarItem: vi.fn() }));

const { CompassView } = (await import('../ui/compass-view')) as unknown as { CompassView: new () => object };

/** A workspace whose right sidebar can be collapsed, and which may already hold a Compass leaf. */
function setup({ panel = false, shown = true, collapsed = false, noRightLeaf = false } = {}) {
	const leftSplit = { collapsed: false };
	const rightSplit = { collapsed };
	const leaves: FakeLeaf[] = [];
	class FakeLeaf {
		view: unknown = { containerEl: { isShown: () => shown } };
		getRoot = () => rightSplit;
		detach = vi.fn(() => leaves.splice(leaves.indexOf(this), 1));
		// Like Obsidian, the leaf holds the new view at once; the open finishes later.
		setViewState = vi.fn(async ({ type }: { type: string }) => {
			this.view = Object.assign(new CompassView(), { containerEl: { isShown: () => shown } });
			if (type === 'compass') leaves.push(this);
			await Promise.resolve();
		});
	}
	if (panel) {
		const leaf = new FakeLeaf();
		leaf.view = Object.assign(new CompassView(), { containerEl: { isShown: () => shown } });
		leaves.push(leaf);
	}
	const workspace = {
		leftSplit,
		rightSplit,
		getLeavesOfType: (type: string) => (type === 'compass' ? [...leaves] : []),
		getRightLeaf: vi.fn(() => (noRightLeaf ? null : new FakeLeaf())),
		revealLeaf: vi.fn(async () => {}),
	};
	const plugin = { app: { workspace } } as unknown as CompassPlugin;
	return { plugin, workspace, leaves };
}

describe('openCompassPanel', () => {
	it('opens the panel in the right sidebar and reveals it', async () => {
		const { plugin, workspace, leaves } = setup();
		const view = await openCompassPanel(plugin);
		expect(view).toBeInstanceOf(CompassView);
		expect(leaves).toHaveLength(1);
		expect(leaves[0]?.setViewState).toHaveBeenCalledWith({ type: 'compass', active: true });
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[0]);
	});

	it('reveals the panel it already has instead of opening another', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true });
		await openCompassPanel(plugin);
		expect(workspace.getRightLeaf).not.toHaveBeenCalled();
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[0]);
	});

	it('opens one panel when called twice at once', async () => {
		const { plugin, workspace, leaves } = setup();
		const [a, b] = await Promise.all([openCompassPanel(plugin), openCompassPanel(plugin)]);
		expect(a).toBe(b);
		expect(workspace.getRightLeaf).toHaveBeenCalledTimes(1);
		expect(leaves).toHaveLength(1);
	});

	it('is null when there is no right sidebar leaf to open it in', async () => {
		const { plugin, workspace } = setup({ noRightLeaf: true });
		expect(await openCompassPanel(plugin)).toBeNull();
		expect(workspace.revealLeaf).not.toHaveBeenCalled();
	});
});

describe('toggleCompassPanel', () => {
	it('opens the panel when there is none', async () => {
		const { plugin, leaves } = setup();
		expect(await toggleCompassPanel(plugin)).toBeInstanceOf(CompassView);
		expect(leaves).toHaveLength(1);
	});

	it('closes the panel when it is showing', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true });
		const leaf = leaves[0];
		expect(await toggleCompassPanel(plugin)).toBeNull();
		expect(leaf?.detach).toHaveBeenCalled();
		expect(workspace.revealLeaf).not.toHaveBeenCalled();
	});

	it('reveals the panel when it is behind another tab', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true, shown: false });
		await toggleCompassPanel(plugin);
		expect(leaves[0]?.detach).not.toHaveBeenCalled();
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[0]);
	});

	it('reveals the panel when its sidebar is collapsed', async () => {
		const { plugin, workspace, leaves } = setup({ panel: true, collapsed: true });
		await toggleCompassPanel(plugin);
		expect(leaves[0]?.detach).not.toHaveBeenCalled();
		expect(workspace.revealLeaf).toHaveBeenCalledWith(leaves[0]);
	});

	it('reuses an open in progress rather than closing the panel it is opening', async () => {
		const { plugin, leaves } = setup();
		const opening = toggleCompassPanel(plugin);
		const second = toggleCompassPanel(plugin);
		expect(second).toBe(opening);
		await opening;
		expect(leaves).toHaveLength(1);
		expect(leaves[0]?.detach).not.toHaveBeenCalled();

		// Once the open has finished, the next toggle closes the panel.
		expect(await toggleCompassPanel(plugin)).toBeNull();
		expect(leaves).toHaveLength(0);
	});
});
