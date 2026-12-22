# Compass

Compass keeps a Dotted Folgezettel Zettelkasten in Obsidian in order. Every main note has a place in a sequence, set by its ID (like `3a.1b`, where each dot marks one more branch off the same parent), and Compass checks that the sequence follows fixed rules.

Dotted Folgezettel is a flavour of classic Folgezettel. Classic IDs alternate numbers and letters (`3a1b`): adding a segment starts a branch (`3a` → `3a1`) and incrementing it continues that branch (`3a2`). A second, separate line of thought off `3a` has nowhere of its own to go. Dotted Folgezettel adds dots to give it one (`3a.1`), so each branch keeps its own sequence.

## Features

- **Compass panel**: select the compass icon in the ribbon, or run **Compass: Toggle panel**, to see lint issues for the open note (**This note**) or for every main note (**All notes**).
- **Lint checks**: missing, malformed and duplicate IDs; orphans and skipped branches; missing or mismatched previous links; and, optionally, headings that don't match the note's title. See the [note rules](packages/core/spec/dotted-folgezettel-ids.md#5-note-rules) and the [Compass rules](docs/spec/compass-rules.md) for what each check flags.
- **New notes**: right-click a main note in the file explorer, or run the command on the open note, for **New next note** (on a last note: `3a` → `3b`), **New branch** (once the next note exists: `3a` → `3a1`, or the next free `3a.1`) and **New chain** (the next unused root: `5a`). Compass picks the ID, asks for a title and adds the previous link.
- **Lint automatically**: on by default, Compass re-lints when a main note or setting changes. Turn it off to lint only with **Compass: Lint note** or **Compass: Lint all notes**.

## Install

In Obsidian, open **Settings → Community plugins → Browse**, search for Compass, then select **Install** and **Enable**.

To install by hand, download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/theselftaughtdev42/compass/releases/latest), copy them to `<Vault>/.obsidian/plugins/compass/`, reload Obsidian, then turn on Compass in **Settings → Community plugins**.

Then set your main notes folder in **Settings → Compass**: Compass reads only that folder and lints nothing until it is set. Enter `/` to use the whole vault. The folder is flat: notes in its subfolders aren't linted, and each one gets a *Note in a subfolder* issue saying so.

## Quick start

A main notes folder might hold:

```text
Main/
├── 0-Loose idea.md
├── 1-Topic.md
├── 1a-First idea.md
├── 1a1-Detail on the first idea.md
├── 1a.1-Another line off the first idea.md
└── 1b-Next idea.md
```

- **Main note**: a note at the top level of the main notes folder. Its filename is `<ID>-<title>`, or just `<ID>`.
- **ID**: a Dotted Folgezettel ID fixes the note's place in the sequence. `1` is an optional topic head note that introduces chain 1. `1a` is the first note in the chain and `1b` comes after it. `1a1` starts a branch off `1a`, and `1a.1` starts a second, separate branch off it.
- **Previous link**: every note in a chain links to its predecessor, the note directly before it, in a `previous` property. `1a1-Detail on the first idea.md` starts:

  ```yaml
  ---
  previous: "[[1a-First idea]]"
  ---
  ```

- **Standalone note**: a note in chain 0, like `0-Loose idea`, has no place in a sequence yet, so it needs no previous link.

**New next note**, **New branch** and **New chain** pick the ID and add the previous link for you.

## Settings

In **Settings → Compass** you set the main notes folder, choose whether Compass lints automatically and shows its issue count in the status bar, and turn on optional checks, such as matching each note's heading to its title.

## Platform

Works on desktop and mobile, with Obsidian 1.13.0 or later. The status bar count is desktop only.

## Support

Report bugs and ideas in [GitHub Issues](https://github.com/theselftaughtdev42/compass/issues).

## Contributing

Setup, tests, CI and releases are in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

[0BSD](LICENSE)
