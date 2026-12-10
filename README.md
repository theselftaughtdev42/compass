# Compass

Compass keeps a Dotted Folgezettel Zettelkasten in Obsidian in order. Every main note has a place in a sequence, set by its ID (like `3a.1b`, where each dot marks one more branch off the same parent), and Compass checks that the sequence follows fixed rules.

Dotted Folgezettel is a flavour of classic Folgezettel. Classic IDs alternate numbers and letters (`3a1b`) and can only grow one branch off each note; Dotted Folgezettel adds dots so a note can have more branches (`3a1` is the first branch off `3a`, `3a.1` the second) without renumbering.

## Features

- **Compass panel**: select the compass icon in the ribbon, or run **Compass: Toggle panel**, to see lint issues for the open note (**This note**) or for every main note (**All notes**).
- **Lint checks**: missing, malformed and duplicate IDs; orphans and skipped branches; missing or mismatched previous links; and, optionally, headings that don't match the note's title.
- **Lint automatically**: on by default, Compass re-lints when a main note or setting changes. Turn it off to lint only with **Compass: Lint note** or **Compass: Lint all notes**.

## Install

Copy `main.js`, `manifest.json` and `styles.css` to `<Vault>/.obsidian/plugins/compass/`, reload Obsidian, then turn on Compass in **Settings → Community plugins**. Set your main notes folder in **Settings → Compass**.

## Development

```bash
npm install
npm run dev
```
