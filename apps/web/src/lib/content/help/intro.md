---
id: intro
title: Getting Started
description: Learn how Codex Cryptica stores campaign notes and how to begin building a local, connected world.
tags: [basics, vault, workflow]
rank: 1
---

## Welcome to Codex Cryptica

**In short:** Codex Cryptica is a place to build and run your tabletop campaign — your characters, places, factions, maps, and notes, all in one workspace. Your working vault is saved on your device. No account is needed for local writing, and the core tools work offline after the app has loaded. AI requests send relevant context to a provider; publishing and opted-in cloud backups also upload data.

You'll see a few Codex-specific words as you go — a **Vault** is one world (your whole campaign), a **Chronicle** is an entity's main text (its description), and **Lore** is the private part, shown as **GM notes**. Don't worry about memorising them; they're explained in context the first time they matter.

For power users: your worlds are saved as clean local Markdown files (in the browser's Origin Private File System), so they remain fully yours, portable, and safe from cloud platform lock-in.

---

## Quick Start: Your First 5 Minutes

Follow this quick checklist to set up your first vault and see Codex Cryptica's core workflow in action. The same getting-started checklist is in **Settings → Help**, with a button to replay the welcome tour any time:

1. **Create a vault**: Open the vault switcher, choose **NEW**, and name your world.
2. **Add an entity**: Use **+ Create** in the header or **+** in the explorer, choose **Character**, and name your character.
3. **Write**: Open the entity, click **Edit**, write its text and any **GM notes**, then **Save changes**.
4. **Connect**: Create a Location, return to the character’s **Overview** tab, and use **+ Add** under Connections to link them.
5. **Explore**: Open the **Graph** to see both entities and their connection. Use **Groups** for connected group backgrounds, or **Redraw** to rearrange the graph.

For AI revisions, use **AI Revise Description** (sparkles) in the entity side panel or Zen Mode. Review the draft before **Apply Changes**. See [Creating and Editing Entities](/help#help/creating-and-editing-entities).

---

## 1. Vaults & The Workspace

Your worldbuilding begins with a **Vault**—a dedicated workspace containing all of your campaign's entities, relationships, custom calendars, and spatial layouts.

- **Absolute Sovereignty**: Vault files reside locally in your browser's **Origin Private File System (OPFS)**.
- **Opening/Switching Vaults**: Click the vault indicator or the **folder icon** in the top-left toolbar to switch campaigns or initialize a new vault.
- **Importing existing campaigns**: You can import existing markdown folders or JSON structures using the **Import** utility to seed your Codex instantly.

---

## 2. Core Concepts: Entities, Chronicles, & Lore

Every person, place, or thing in your world is represented as an **Entity**.

- **Entities**: Classified by category (Character, Creature, Location, Item, Event, Faction, or Note).
- **Chronicles**: The entity's main text, written in Markdown. It is the entity's description. Some themes show their own word beside it, such as _Tome_, _Log_, or _Journal_.
- **Lore**: The private part of an entity, shown as **GM notes** (a theme may show its own word beside it). It is only visible to the GM and is used by the **Lore Oracle (AI)** as confidential context. It is automatically stripped when sharing or publishing player-facing snapshots.
- **Hierarchy & Nesting**: In the left-hand Explorer panel, drag and drop entities to nest them (e.g., place a _Tavern_ inside a _City_). CC automatically checks for recursive loops to prevent cycle errors, and deleting a parent automatically promotes child entities to the root level.

---

## 3. Writing & Bidirectional Linking

CC features a bidirectional link editor (built on **Tiptap**). Connecting your notes is seamless and instantaneous.

- **Entity Auto-Links**: In read mode, any text matching an entity's name or its registered **aliases** is automatically highlighted as a clickable link.
- **Command Bar (Slash Commands)**: Type a forward slash `/` in the **Lore Oracle chat** to discover chat commands:
  - `/connect`: Initiate high-speed linking.
  - `/merge`: Consolidate duplicate entries.
- **Efficient Connecting**:
  - _Visual Connector_: Use the **Chain Link** icon in the graph toolbar.
  - _Quick Connect_: Type `/connect "Eldrin" is the mentor of "Kaelen"` to create a relationship.
  - _Tab Sequence_: Type `/connect` and press **Enter** to open the wizard, then use `Tab` to cycle from **Source** → **Label** → **Target** with keyboard auto-completion.
- **Merging Entities**: Consolidate redundant files via `/merge "Old Notes" into "Kingdom of Aethel"`. CC redirects all incoming/outgoing graph connections automatically. Type `/merge oracle` to open the AI Merge Wizard to synthesize the texts into a single cohesive lore chronicle.

---

## 4. Chronology & Custom Calendars

Browse your campaign history through a month-grid calendar, running agenda list, or linear timeline.

- **Scroll-Wheel Date Picker**: A center-align snapping wheel interface designed for desktop and mobile scroll-snapping.
  - **Granularity**: Select dates by Year, Month, Day, or **Anchor** (intercalary festival days outside standard months).
  - **Keyboard Override**: Click the keyboard icon on any wheel to type a year directly.
  - **Conflict Repair**: If calendar settings are modified, the picker alerts you of invalid dates and prompts an auto-repair.
- **Custom Campaign Calendars**: Go to **Vault Settings** to disable the standard Gregorian calendar and define custom months, lengths, and epoch suffixes (e.g. "AF" or "BCE").
- **Undated & Approximate Events**: Approximate events are safely displayed under a special **Undated/Approximate** section in the Agenda to keep the calendar grid clean.

---

## 5. Campaign Views: Graph, Canvas, Map, Calendar, & Table

Codex Cryptica provides multiple ways to visualize and interact with your lore, allowing you to swap perspectives on the fly:

- **Interactive Knowledge Graph**: The default web showing how character networks, factions, and locations connect. Use `Scroll` to zoom, `Drag` to pan, and click a node to open its details. Swappable layout modes (Redraw, Stable Pin, Orbit, Timeline) help organize your space.
- **Spatial Canvas**: A whiteboard-style workspace where you can manually place cards, write notes, draw lines, and group entities visually. Perfect for plot-mapping or designing "murder boards."
- **Tactical Map (VTT)**: Upload high-resolution maps, drop interactive tokens, track positions, draw measurements, and manage player fog-of-war for combat or region exploration.
- **Chronology Views**: Browse campaign history via a month-grid **Calendar**, a clean running **Agenda** list (which houses undated or approximate events), or a linear chronological **Timeline**.
- **Entity Table View**: A spreadsheet-style grid to quickly sort, filter, and review attributes and metadata across all entities in a high-density, structured list.

### Graph Interaction Tips

- **Connect Mode**: Press `C` to toggle manual connect mode (click a source node, then click a target node to build a relationship edge).
- **Node Labels**: Press `L` to toggle node titles on and off.
- **Fog of War**: Mark nodes or entire sub-branches as GM-only/Private. These nodes fade in your view and are completely omitted from player-facing exports.

---

## 6. The Lore Oracle (AI Assistant)

The Lore Oracle is your co-author and worldbuilding assistant. It runs on the free shared AI, or on your own Google Gemini key.

- **Context-Aware Chat**: Unlike generic AI chatbots, the Oracle retrieves relevant entities, notes, and local neighbor nodes from your graph to ground its responses in your specific world lore.
- **Connection**: See **Settings → Intelligence** for system-proxy access or a personal key. See **Oracle AI Access and Personal Keys** for the provider and privacy details.
- **Oracle Commands**:
  - `/draw [subject]`: Generate an image for an entity using your world's custom **Art Direction** metadata or theme styles.
  - `/revise`: Generate suggested text and GM notes for a selected entity in chat. You can also use **AI Revise Description** in the entity side panel or Zen Mode (in the **More** menu), then review and apply or discard the draft.
  - `/create [concept]`: Ask the Oracle to draft a new entity.
- **Guest Character Chat**: Let players chat in-character with Characters. GMs can review transcripts to turn conversational roleplay into official lore.

---

## 7. Campaign Generators & Sandbox Hub

Quickly populate your world with rich lore, even when offline.

- **Campaign Generators**: Click the **Wand** icon in the explorer to generate Characters, Creatures, Locations, Items, Factions, or Events directly inside your active campaign vault.
- **Local vs. Co-Author Mode**: Online, the Oracle writes custom descriptions. Offline, the generators fall back to built-in local random tables, guaranteeing you always get a result.
- **Generator Hub**: Swap to the standalone **Generator Hub** to generate content in a sandbox workspace. Review, edit, and tweak drafts, then hand them off directly into your active campaign.

---

## 8. Syncing & Sharing Player Snapshots

- **Local Disk Sync**: Use the **File System Access API** to automatically mirror your browser's OPFS vault to a directory on your local hard drive.
- **Google Drive Cloud Sync**: Sync your campaigns across devices.
- **Publishing Guest Snapshots**: Share your world with players without spoiling the plot. Under **Settings > Publishing**, publish a read-only snapshot of your campaign to Cloudflare R2.
  - Redacts all GM-only/Private nodes and maps.
  - Redacts the `Lore` and `Art Direction` fields.
  - Replaces links to secret files with `[Redacted]`.

---

## 9. Related Blog Posts

- [Getting Started with Codex Cryptica](/blog/getting-started-guide) — Full walkthrough for GMs and worldbuilders.
- [Why Codex Cryptica Over Obsidian](/blog/why-codex-cryptica-over-obsidian) — The spatial, local-first philosophy behind Codex Cryptica.
- [Lore Oracle: Co-GM, Not the Author](/blog/lore-oracle-not-the-author) — Deep dive into AI worldbuilding memory and co-creation.
