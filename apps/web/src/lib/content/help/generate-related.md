---
id: generate-related
title: Generating Related Entities
description: Expand your campaign with new entities grounded in a selected entity and its nearby connections.
tags: [oracle, generate, create, entities, connections]
rank: 8
---

## What Generate Related does

In an entity’s detail panel, **Generate Related** opens a generator pre-loaded with that entity and its nearby connections as context. It drafts a new entity that fits your existing lore; use the Family tab separately to view relatives across generations.

1. Open the source entity’s **Status** tab in the side panel or Zen Mode.
2. Click **Generate Related** near the top of the tab.
3. Choose a generator type and adjust its options and instructions.
4. Click **Generate**, then review the title, type, Chronicle, Lore and labels.
5. Leave **Link to source entity** on to create a relationship to the source, or turn it off for an unlinked draft.
6. Click **Open in Editor** to review the draft in the entity view.
7. Use **Apply Changes** to keep the generated text, or **Discard** to remove the new draft entity.

**Back** returns to configuration without creating an entity. Open in Editor creates a temporary entity record for review; generating the preview alone does not save a new entity.

### Grounded One-Shot Adventures

You can also choose **One-Shot Adventure Builder** (under **Adventures & Scenarios**) from **Generate Related**. Codex grounds the adventure in the source entity, its immediate connections, and a small world sample while keeping hidden entries GM-only. Before saving, you can review the scene timings, optionally pick a parent entry (defaulting to the source entity when visible) and whether to link the source entity, and inspect a spoiler-safe preview of the structured adventure graph (root adventure note, scenes, GM briefing, endings, NPCs, locations, typed connections, and a shared `adventure:<slug>` label). Exact provenance matches on retry reuse automatically as read-only, while ambiguous title matches default to **Create new** unless you explicitly choose **Reuse existing**. Once saved, use **Open adventure root**, **Filter by adventure label**, or **Close**.

The source’s relevant lore is sent to the AI service when AI generation is enabled. With **AI Disabled**, the campaign generators use local templates instead. Generate Related is unavailable in a guest vault.

See [In-App Campaign Generators](/help#help/in-app-generators) for generator configuration and privacy details.
