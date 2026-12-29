# Compass

Compass keeps a Dotted Folgezettel Zettelkasten in Obsidian in order. Every main note has a place in a sequence, set by its ID (like `3a.1b`, where each dot marks one more branch off the same parent), and Compass checks that the sequence follows fixed rules.

Dotted Folgezettel is a flavour of classic Folgezettel. Classic IDs alternate numbers and letters (`3a1b`): adding a segment starts a branch (`3a` → `3a1`) and incrementing it continues that branch (`3a2`). A second, separate line of thought off `3a` has nowhere of its own to go. Dotted Folgezettel adds dots to give it one (`3a.1`), so each branch keeps its own sequence.

## Features

- **Compass panel**: select the compass icon in the ribbon, or run **Compass: Toggle panel**, to see lint issues for the open note (**This note**) or for every main note (**All notes**).
- **Lint checks**: missing, malformed and duplicate IDs; orphans and skipped branches; missing or mismatched previous links; and, optionally, headings that don't match the note's title. See the [note rules](packages/core/spec/dotted-folgezettel-ids.md#5-note-rules) and the [Compass rules](docs/spec/compass-rules.md) for what each check flags.
- **New notes**: right-click a main note in the file explorer, or run the command on the open note, for **New next note** (on a last note: `3a` → `3b`), **New branch** (once the next note exists: `3a` → `3a1`, or the next free `3a.1`) and **New chain** (the next unused root: `5a`). Compass picks the ID, asks for a title and adds the previous link.
- **Sleeping notes**: right-click a note with no place among your main notes yet, or run the command on the open note, and choose **Put to sleep** to move it to your Sleeping folder. Compass never lints sleeping notes.
- **Similar notes** (off until you turn it on): right-click a note with no place yet, or run the command on the open note, and choose **Find similar notes** to see which notes are close to it in meaning, then select a place to establish the note there. It uses Voyage, an online service, with your own key. See [Similar notes](#similar-notes).
- **Always up to date**: Compass lints when Obsidian starts, and again when a main note, the main notes folder or a setting changes. **Compass: Show lint issues for this note** and **Compass: Show lint issues for all notes** open the panel on either tab.

## Install

In Obsidian, open **Settings → Community plugins → Browse**, search for Compass, then select **Install** and **Enable**.

To install by hand, download `main.js`, `manifest.json` and `styles.css` from the [latest release](https://github.com/theselftaughtdev42/compass/releases/latest), copy them to `<Vault>/.obsidian/plugins/compass/`, reload Obsidian, then turn on Compass in **Settings → Community plugins**.

Then set your main notes folder in **Settings → Compass**: Compass lints nothing until it is set. Enter `/` to use the whole vault. The folder is flat: notes in its subfolders aren't linted, and each one gets a *Note in a subfolder* issue saying so.

## Quick start

A main notes folder might hold:

```text
Main/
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

**New next note**, **New branch** and **New chain** pick the ID and add the previous link for you.

### Notes with no place yet

When you have looked at a note and it has no place among your main notes yet, put it to sleep. Set a **Sleeping folder** in **Settings → Compass**, then run **Compass: Put to sleep** on the open note, or right-click a note and choose **Put to sleep**. The note moves to the Sleeping folder with its name, text and properties unchanged, and Obsidian updates links to it as you have set.

A sleeping note needs no ID and is never linted, in subfolders of the Sleeping folder too. The Sleeping folder can be inside the main notes folder, or the other way round, but the two can't be the same folder. A note at the top level of the main notes folder is a main note, so it can't be put to sleep.

## Similar notes

Turn on **Find similar notes** in **Settings → Compass** and add your Voyage key. A **Similar notes** tab then appears in the Compass panel, and Compass prepares your main notes and sleeping notes in the background. The tab shows how far it is.

To find where a note belongs, run **Compass: Find similar notes** on it, or right-click it and choose **Find similar notes**. You can ask about any note that isn't a main note, sleeping notes included. The tab lists up to 10 main notes and sleeping notes, most similar first, whether or not they share any words with yours. Each shows:

- **Strong** or **Weak**: how similar it is. Notes that aren't similar enough are left out, and the tab says if there are none.
- **The place it offers**: its next note if it is a last note, otherwise its next free branch. A sleeping note offers none, as it isn't in a chain.

Below them are the ID a new chain would get and **Put to sleep**.

To establish the note, making it a main note, select a place or the new chain and confirm its title. Nothing changes until you do. Compass then:

- sets its previous link, replacing any it has, or removes it for a new chain;
- corrects or adds its heading, if you have the title heading check on and the note needs it;
- renames it with its ID and title and moves it to the main notes folder. Obsidian updates links to it as you have set.

If main notes changed while you were confirming and the place has been taken, Compass offers the new one. If establishing fails, the note stays where it was and the title you typed is kept, so you can try again.

Results stay while you open the notes listed, until you ask again or close Obsidian. If main notes or sleeping notes change meanwhile, the tab says that some are out of date and offers **Ask again**. While notes are still being prepared, or a lint is due, your request waits. With lint issues the tab shows no results, only a link to the issues, and carries on once they are fixed. If a request fails, the tab says why and offers **Try again**.

### Preparing your notes

Preparing carries on where it stopped after a restart. It waits while your main notes have lint issues.

If something goes wrong, Compass recovers by itself where it can:

- **Voyage fails**: Compass tries again after 10 seconds, 30 seconds, 1 minute, 5 minutes and 15 minutes, then stops.
- **Too many requests**: Compass sends at most one request a minute until your notes are ready. Without a payment card on your Voyage account, expect this when you first turn Similar notes on. If nothing gets through after five tries, that counts as a failure like the one above.
- **You are offline**: preparing pauses, and carries on once you are back online.
- **A note can't be prepared**: the tab names it under **Notes left out**, and the rest carry on. Either Voyage refused it, or it may be too long for what Voyage lets an account without a payment card send a minute, such as a long note in Japanese. Compass sends it again when its text changes, when you restart Obsidian, when you ask for notes similar to it, or when you select **Try these notes again**.
- **Only you can fix it**, such as a rejected key or no credit left: Compass stops at once.

When preparing stops, a notice tells you once, and the tab says why. It starts again when you select **Try again**, ask for similar notes or restart Obsidian, and picks up any changes you made meanwhile.

Once your notes are ready, Compass keeps them up to date by itself. A new or edited note is sent once you haven't changed it for about 30 seconds, and only if its title or body has changed: changing its ID or properties, moving it to the Sleeping folder or deleting it sends nothing. Changes made while there are lint issues are picked up once those are fixed. If your devices' index files sync before the notes themselves, Compass waits up to 5 minutes for the notes, so a note edited while Obsidian was closed can take that long to be sent.

### Your privacy

Compass uses the network for nothing except Similar notes, which is off until you turn it on.

- **What is sent**: the title and body of your main notes and sleeping notes, without their IDs or properties, to [Voyage](https://www.voyageai.com) at `api.voyageai.com`, which turns it into numbers that Compass keeps in your vault to compare on your device. Only the first 30,000 characters of a note are sent. Any other note is sent only when you ask about it, in the same way, and what Voyage returns for it is saved only once it becomes a main note or sleeping note. There is no Compass server. Turning the setting off stops all sending.
- **Training**: Voyage trains its models on what it is sent unless you opt out in your Voyage account, under **Terms of Service**. Opting out needs a payment card on file ([Voyage's FAQ](https://docs.voyageai.com/docs/faq)).
- **Your key**: you use your own Voyage account. Its key is kept in Obsidian's secret storage on each device. The settings file holds only the name you gave it, so add the key on each device under that name.
- **Index folder**: what Voyage returns is kept in a `compass-embeddings` folder at the top of your vault, and stays there when you turn the setting off. What it holds for a note is removed when the note is deleted while Obsidian is open. It is safe to delete, as Compass can make it again, sending your notes again if need be. Your devices share it if it syncs with your vault, so once it has synced, a note one device has prepared isn't sent again by the others. Obsidian Sync syncs it only with **Sync all other types** on.

## Settings

In **Settings → Compass** you set the main notes folder and the Sleeping folder, choose whether Compass shows its issue count in the status bar, turn on optional checks, such as matching each note's heading to its title, and turn on Similar notes.

## Platform

Works on desktop and mobile, with Obsidian 1.13.0 or later. The status bar count is desktop only.

## Support

Report bugs and ideas in [GitHub Issues](https://github.com/theselftaughtdev42/compass/issues).

## Contributing

Setup, tests, CI and releases are in [`CONTRIBUTING.md`](CONTRIBUTING.md).

## License

[0BSD](LICENSE)
