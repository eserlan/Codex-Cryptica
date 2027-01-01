---
id: in-app-generators
title: In-App Campaign Generators
description: Draft campaign characters, factions, settlements, items, and other content with the in-app generators.
tags:
  [
    generator,
    create,
    entities,
    npc,
    faction,
    settlement,
    magic-item,
    holidays,
    festivals,
    calendar,
    one-shot,
  ]
rank: 7
---

## Generate Campaign Entities From Inside Your Vault

The **Campaign Generators** let you create NPCs, factions, settlements, point crawl travel maps, businesses (with their people and rivals), one-shot adventures, magic items, and more directly inside your active campaign vault. The **Holiday & Festival** generator creates one observance or a connected calendar. Every result is previewed before you choose to open it as an entity draft.

### Use generators with AI turned off

Turn off AI with **AI Disabled** in Settings to use local generator templates; no AI key is needed. Review each draft before opening it as an entity.

### How to Open the Generator

- Click the **wand icon** in the vault toolbar at the top of the entity list.
- On mobile, tap the **plus menu** and choose **Generate**.
- From any entity's detail panel, use the **Generate Related** button to open the generator pre-loaded with that entity as context.

### Configuring a Generator

1. Pick a generator type, such as **NPC**, **Faction**, **Settlement**, **Magic Item**, **Holiday & Festival**, or **One-Shot Adventure Builder** (under **Adventures & Scenarios**).
2. Adjust any available options (race, type, rarity, calendar size, session length, etc.). For a holiday calendar, choose a scope and size, then optionally add cultural, seasonal, religious, or historical context and important people or events.
3. Click **Generate** to produce a draft. Holiday calendars include individual observances with traditions, timing, who observes them, and table-ready tensions. With AI enabled, the Oracle writes the draft for you; if AI is unavailable or turned off, generators fall back to a built-in local template — so you always get a result, no AI key required.

### Reviewing and Saving

After generation you see a **review screen** showing the full draft. You can:

- Edit the title, type, summary, lore, and labels before committing.
- Toggle **Link to source entity** to automatically create a connection when launched from an entity's context.
- Click **Open in Editor** to review the entity draft, or **Back** to refine the configuration.

**Open in Editor** creates a temporary entity record and opens its suggested Chronicle and Lore for review. **Apply Changes** keeps the generated content; **Discard** removes the new draft entity. Before you choose Open in Editor, the preview does not create an entity.

### One-Shot Adventure Builder

Choose **One-Shot Adventure Builder** under **Adventures & Scenarios** to generate a timed, single-session adventure grounded in your campaign:

- **Staged progress:** With AI enabled, Codex builds the core premise, structure, finale, individual scenes, cast, and playability review step by step. You can click **Cancel** at any time without saving anything to your vault.
- **Edit and refine before saving:** Review and edit the title, premise, hook, objective, stakes, clearly badged **GM-only central truth**, scenes (with live minute-budget checks), NPCs, clues, clock, and endings. You can also copy the **GM cheat sheet** or use **Revise** / **Regenerate** on a single scene or NPC.
- **Structured adventure graph:** Saving creates a linked adventure graph in your vault — a root adventure note, individual scenes, a **GM Briefing & Cheat Sheet**, endings, NPCs, and locations connected by typed links and tagged with a shared `adventure:<slug>` label. You can optionally choose a parent entry under **Save under (parent entry)** (or keep it at the vault root).
- **Entity reuse & retry safety:** Exact provenance matches from an earlier save of the same draft are automatically reused (shown read-only as **Reusing existing**) so retries never create duplicates. Ambiguous title matches in your vault default to **Create new**, or you can explicitly select **Reuse existing** per entry without altering the existing entry's content.
- **Spoiler-safe preview & GM-only secrecy:** The save step previews counts for new entries, reused entries, connections, and hidden GM-only entries. When spoiler shield is active (during Solo Play or on the Adventure route), NPC, location, ending, and reuse details stay hidden until you reveal the adventure, while saving still keeps the graph GM-only. **GM Briefing & Cheat Sheet** and **Endings** always remain hidden from players.
- **Post-save completion:** Once saved, the completion summary lets you jump straight to **Open adventure root**, **Filter by adventure label**, or **Close**.
- **AI Disabled fallback:** With **AI Disabled** or when offline, the builder generates a complete local outline on your device and clearly notes that a local fallback was used.

### Quick Names

On supported public name generators, the **Quick Names** panel rolls names on your device. Tap a name to copy it. The settings row shows the current culture and name type; open it to change them or to choose **First names only**. Pin a name to keep it in the batch when you roll again; select it again to unpin it. **Copy pinned** copies only pinned names, while **Copy all** copies the full current batch. **Ask AI** sends your description and settings to our AI service, and the panel says when the names on screen came from it. For meanings and culture notes, choose **Generate names with notes**.

### Contextual Generation

When the generator is opened from an entity's detail panel, it automatically includes that entity's name and a summary of its immediate neighbors as generation context. This grounds the new entity in your existing lore without sending your full vault to any server.

### Continuing After a Public Generator Import

When you save a result from a public generator into your vault, the imported entry opens with a **Continue building** card suggesting next steps tailored to what you imported:

- **NPCs & characters**: link the character to a faction or place via the Connections tab, create a new linked entry, or open Solo Adventure setup (when **AI Disabled** is turned on, **View on the graph** replaces the adventure option).
- **Point crawls**: explore the imported locations on the graph, add a connected location, or open the entries in the Table view.
- **Star systems**: add a planet or station, connect a faction, or explore the system on the graph.
- **Other generators**: add a connection, view the entry on the graph, or run **Generate related** (replaced by **Create another entry** when **AI Disabled** is turned on).

You can dismiss the card at any time without affecting your imported entries; all of these actions remain available from the entity detail panel and main navigation.

### Privacy

When AI generation is enabled, your instruction plus a small, bounded slice of relevant lore (the source entity and its immediate neighbours) is sent to the Lore Oracle to write the draft — your **full vault is never sent**. When Oracle Memory is enabled for a supported system-proxy conversation, context can also be retained server-side between turns. A personal-key connection bypasses that proxy memory path. Prefer to keep everything on your device? Turn **AI Disabled** on in Settings: generators then use built-in local templates and no generation context leaves your device. A personal API key still sends AI requests and relevant lore to the selected provider; it changes the connection, not where the AI runs.

### Related Blog Posts

- [AI Campaign Prep Without Losing Your Voice](/blog/ai-campaign-prep-without-losing-your-voice) — How to use generators to accelerate prep while keeping full creative control.
- [Drafts Are Not Canon](/blog/drafts-are-not-canon) — Why previewing drafts before saving maintains lore integrity.
