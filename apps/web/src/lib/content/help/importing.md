---
id: importing
title: Importing Notes
description: Turn text, Word, and JSON notes into structured campaign entities and relationships.
tags: [import, oracle, resume, cif, json, ai, chatgpt, claude, gemini]
rank: 8
---

# Importing Content

Codex Cryptica can transform your unstructured notes into a structured Knowledge Graph using the Lore Oracle.

## How it Works

1. **Upload**: Drag and drop your `.txt`, `.docx`, or `.json` files.
2. **Analysis**: The Oracle breaks your documents into chunks and analyzes them to find characters, locations, and items.
3. **Review**: You review the discovered entities and their relationships before adding them to your vault.

## Import Files

If you already have Codex Cryptica files on your computer — from another vault, a folder you saved, or a portable backup you unzipped — you can bring specific ones straight in, no AI analysis needed:

- **Drag and drop**: Drag individual files, or a whole folder, onto the **Import Files** area.
- **Choose Files**: Use the button to pick files from the traditional file upload dialog instead.
- **Review before anything is written**: You'll see exactly what was picked up, how many files will be added, and how many already exist in this vault (those are always skipped — this flow never overwrites, updates, or merges existing entities).
- **Images come along automatically**: If a dropped file references an image, that image (and its thumbnail) is included automatically whenever it was part of the same drop — for example when you drag in a whole folder. If it wasn't, you'll be prompted to add the image file directly or, in browsers that support it, grant access to the source folder so it can be found there.

## Import Files or the Shelf?

For an existing monster, character or other entity in another vault in this
browser, the **Shelf** is the direct route: send it to the Shelf, switch vaults,
and choose **Import into this vault**. Use **Import Files** for Markdown files
and their assets on your computer. File import skips entries already present;
Shelf imports keep both entries by renaming incoming title clashes.
See [The Shelf](/help#help/entity-shelf).

## Dedicated Importer

For uninterrupted world-building, clicking **IMPORT** in the top menu or the Entity Palette opens a dedicated, distraction-free popout window.

- **Seamless Sync**: Any entities you import or review in this popup are instantly saved and synchronized back to your main graph in real-time. No manual refresh required!

## Import a World File Written by AI (CIF)

An AI assistant such as ChatGPT, Claude or Gemini can turn your campaign notes into a **CIF** file (Codex Interchange Format): one JSON file holding your characters, places, factions and the links between them. Importing it needs no AI key.

1. Open the [CIF world file guide](/cif-import) and copy the prompt.
2. Give the prompt and your notes to the assistant. Whatever you share goes to that provider, so leave out anything you want to keep private.
3. Save its answer as a file called `world.cif.json`.
4. On the Import page, drop the file on **Drag files here or paste content**, or choose it with **Browse Files**. The **Import Files** area above only takes Markdown files.
5. Check the entries, links and warnings, then confirm. Nothing is written to your vault before that, and the import runs on your device.

If the file can't be read, the importer tells you what is wrong. Paste that message back to the assistant and ask it to correct the file.

To bring in a newer version later, ask the assistant to keep the same `source` details and entry keys. Codex then recognises the entries it already has, and you choose **Skip**, **Update** or **Create** for each one. The prompt covers text only, so pictures are not included.

### Private content in CIF 1.1

CIF 1.1 files can hold GM-only text, which goes to your GM Notes, and can hide entries and links from players. When you choose Update, tick each change that would reveal something or replace your GM Notes. Unticked changes are left out. Skip leaves an entry and its links as they are.

The file isn't encrypted: anyone who has it can read the hidden parts. The guide's prompt still writes CIF 1.0, which has no private content.

To convert a published adventure you own into something you can play, use the [Adventure JSON guide](/adventure-import) instead.

## Import a Kanka Campaign

Kanka's structured campaign export works without an AI key:

1. In Kanka, request a **JSON campaign export** and download the generated ZIP.
2. Drop the ZIP directly into Codex's importer. Do not unpack or convert it first.
3. Review the entities, labels, attributes, explicit relations, and linked images before committing them to the current vault.

Codex imports a copy and does not change the campaign in Kanka. Kanka permissions, dashboards, family-tree layouts, plugins, themes, and bookmarks are not part of Kanka's standard export and cannot be recreated by this import.

## Import a Chronica Campaign

Chronica's JSON exports also work without an AI key:

1. In Chronica, export your campaign as JSON. You get one file per section (characters, places, quests and so on).
2. Drop all the files from that campaign into Codex's importer at once. Files from a different campaign are refused.
3. Review the entries and their connections before committing them to the current vault.

Characters, places, kinships and encounters become characters, locations, factions and events. Quests, adventure notes and maps come across as notes, and GM secrets go into each entry's private lore. Map images are not included, and stats are kept as metadata rather than stat sheets. Codex imports a copy and does not change your campaign in Chronica.

## Resilient Imports

Large documents can take time to process. The system automatically tracks your progress:

- **Automatic Resume**: If you close the app or lose connection, re-selecting the same file will resume exactly where you left off.
- **Content-Aware**: We use unique file fingerprints (hashes) to remember progress even if you rename your files.
- **Visual Tracking**: The segmented progress bar shows you exactly which parts of your file have been analyzed, skipped, or are currently active.

## Manual Restart

If you want to re-analyze a file from scratch, click the **Restart** button in the import dialog to clear its saved progress.

## Related Blog Posts

- [How Import Works: Local-First Migration](/blog/how-import-works) — Comprehensive guide to converting notes into structured knowledge graphs.
