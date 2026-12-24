# One Compass panel, linting automatically

Lint issues reach the user through a single side panel in the right sidebar, rather than file explorer markers, a modal or inline editor decorations. The panel shows the latest lint run from one plugin-level lint store, so opening it shows results straight away without linting.

The store lints once the workspace layout is ready, then re-lints, debounced, whenever a main note is created, deleted, renamed or re-indexed, the main notes folder or a folder above it is created, deleted or renamed, or a setting changes, whether or not the panel is open. Nothing else asks for a lint: the lint commands only open the panel.

## Considered options

- **File explorer markers**: rejected for now. They depend on Obsidian's internal explorer DOM, don't work well on mobile, and have no room for several lint issues per note or for the fixes #6 will add.
- **Modal**: rejected. It disappears when closed, so you can't work through the issues while editing notes.
- **Manual by default**: rejected. A panel stuck on "Not run yet" hides the state of the vault behind a command. The concern behind it, the "keep startup light, avoid excessive vault scans" guidance, is met another way: the lint reads only the metadata cache in one linear pass, never file contents, and the first lint waits for the layout to be ready rather than running during `onload`.
- **A setting to turn automatic linting off**: removed. **Lint automatically** let the user lint only when they asked, so everything relying on lint results had to handle them being missing or out of date.
- **Linting when the panel opens**: rejected. It would keep lint state inside the panel, leaving nothing for other surfaces to read while it's closed.

## Consequences

- Every other lint feedback surface (markers, fixes, status bar) reads from the lint store, not a lint of its own.
- The Compass panel holds no lint state: it renders the store's run and re-renders when it changes.
- Until a main notes folder is set, the store lints nothing and the panel and status bar ask for one, over every other state.
- A lint that finds the main notes folder missing wipes the store's run, so no surface reports lint issues for a folder that isn't there.
