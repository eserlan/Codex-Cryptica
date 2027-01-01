---
id: adventure-generator
title: Adventure Generator & Horizon Prep
description: Prepare short arcs and multi-session campaigns upfront or act by act with progressive Horizon expansion.
tags: [generator, adventure, horizon, campaign, canvas, prep, hydrate, vault]
rank: 22
---

## Adventure Generator & Horizon Prep

The **Adventure Generator** drafts non-linear tabletop scenarios organised around a central situation, competing factions, leads that open gated locations, escalating threats, and possible outcomes.

### Choosing an Adventure Scale

Pick the scale that matches your table schedule:

- **Short Arc (2–3 Sessions):** Adds multi-act pacing, faction webs, and a stronger midpoint turn.
- **Campaign Arc (4–6 Sessions):** Expands into four acts with rival agendas, interlocking gates, and multi-path climax Crucibles.

For a single session, use the **One-Shot Adventure Builder** instead — available both inside your campaign vault (under **Adventures & Scenarios**) and on the public generators page: it plans the night in timed scenes with a GM cheat sheet, structured adventure graph materialisation, explicit entity reuse, and GM-only secrecy. One-shot adventures you made here earlier still open as before.

### Horizon Mode (`Prep Act I Only`)

For **Short Arc** and **Campaign Arc** adventures, you can enable **Prep Act I Only (Expand Later)** before generating. Rather than drafting every later scene upfront before play changes your campaign, Horizon Mode:

1. **Locks global truth:** Sets the title, throughline, cold open, initial situation, objective, hidden truth, midpoint turn, and at least three faction agendas upfront.
2. **Details Act I in full:** Writes complete four-beat cards (situation, hazard/tactic, leverage, and dilemma) for every opening location, NPC, clue, and threat.
3. **Sketches later acts on the horizon (Acts II–III for Short Arc, Acts II–IV for Campaign Arc):** Creates lightweight Horizon cards showing each node's **hook**, **stakes**, optional **gate**, and owning **faction** without inventing rigid later prose too early.

### Expanding Acts & Nodes as You Play

Below the generated draft, the **Horizon Prep** panel groups unexpanded sketches by act:

- **What happened so far / Party choices:** Optional notes summarising new alliances, burnt locations, or missed clues from recent sessions. Expansion weaves these updates into new cards, creates backup clue routes if a lead was lost, and adjusts downstream Horizon hooks.
- **Expand:** Turn a single Horizon location, NPC, clue, threat, or climax into full GM prep.
- **Prep Next Act:** Expand every remaining Horizon node in the earliest unexpanded act in one coordinated pass.
- **Locked canon protection:** Expanding later acts never rewrites already-detailed Act I cards or your locked global truth.
- **Offline fallback:** If AI is unavailable or turned off, expansion uses local genre tables automatically and honours your party choices notes.
- **All acts detailed & GM cheat sheet:** Once every Horizon node is expanded, copy the compact **Copy GM sheet** for quick table reference or save the scenario into your local Codex vault.

### Expanding Horizon Nodes on Adventure Canvas

Opening an adventure in **Adventure Canvas** preserves Horizon metadata alongside your node graph:

- Horizon cards display a dashed border, an **Act · Horizon** badge, and their hook/stakes preview.
- Click any Horizon node to view its sketch in the inspector drawer, enter optional **What happened so far / Party choices**, and choose **Expand on Canvas**.
- Canvas updates its layout and graph checks automatically, saves the updated canvas locally, and syncs the updated GM lore back to the linked Vault Note when one exists.
- Guest vault views remain read-only; Horizon expansion controls are hidden for guests.

### Status Pills and Outcome Notes

Track what happened at the table directly on Adventure Canvas:

- **Status pill:** Every adventure card shows a small status pill. Click it to cycle the node through **Undiscovered → Active → Resolved → Burned** and back. The card gains a coloured left edge for active, resolved and burned nodes.
- **Outcome note:** Open a node to pick its status from the **Play state** buttons and write a one-line **Outcome note** (up to 180 characters), such as "Party torched the mill". Notes show under the card title for the GM.
- **Saved straight away:** Changes are saved to your canvas on this device immediately, without calling the AI. If a save fails, the change is undone and you see a notice.
- **Kept through expansion:** Expanding a Horizon node keeps every status and outcome note already on the canvas, along with any Vault links.
- **Guests:** Guests cannot change statuses or see outcome notes. Shared guest canvases leave out statuses and notes altogether.

### Escalation Clock & Prep Next Act on Canvas

When the scenario has escalation beats, the canvas toolbar shows the clock (for example **Escalation 2/4**) with **−** and **+** buttons and the current beat. Each step saves straight away on your device. **Prep Next Act (Act N)** opens a small panel that expands every remaining Horizon node in the earliest unexpanded act, with AI or locally. Your node statuses, outcome notes and the clock step are kept through the expansion. If AI fails, Codex falls back to local tables and keeps your text.

Both this panel and a Horizon node's drawer pre-fill **What happened so far / Party choices** from the canvas: the clock step, burned, resolved and active nodes, and their outcome notes. Burned leads are listed as `Burned:`, which prompts a backup clue route. Once you type in the field, canvas changes no longer overwrite your text; select **Refresh from Canvas state** to replace it with the current summary. Guests see neither the clock, its beats nor Prep Next Act.

### Hydrating Adventure Nodes into Your Vault

Hydrating turns a detailed Adventure Canvas node into a full Vault entry (such as a character, faction, villain, creature, location, item or handout) and links the node to it. Sketched Horizon nodes must be expanded first.

- **One node:** open the node and use the Vault Hydration section. Secrets and leverage always go to the GM-only lore, never to the player-facing text. Which choices you get depends on the node type:

  | Node type                | Vault entry type               | Visibility choice                  |
  | ------------------------ | ------------------------------ | ---------------------------------- |
  | NPC                      | Character or Faction           | No (Player-Visible)                |
  | Threat                   | Villain / BBEG or Creature     | GM-Only (Hidden) or Player-Visible |
  | Clue                     | Item / Relic or Note / Handout | GM-Only (Hidden) or Player-Visible |
  | Location and other types | Chosen automatically           | No (uses the type's default)       |

  _GM-Only (Hidden)_ keeps the entry out of player views and guest shares; links to hidden clues and requirements are always created hidden.

- **Act I in one go:** use **Materialize Act I** on the canvas to hydrate every Act I node that is not yet in your Vault. You can cancel at any time; entries already saved stay saved and linked.
- **With AI or locally:** _Hydrate with AI_ sends the node's title, type, role, description and public relationships, the adventure genre, the scenario title, and the names, types, roles and relationships of its player-visible connected nodes to the configured AI model to write a richer entry. Secrets, leverage and the scenario's locked truth are never sent. _Hydrate Locally_ builds the entry on your device from the node as written, without contacting the AI model or the online artwork catalogue, and is the only option offline or when AI is turned off. The quick hydrate button on a canvas card always works locally.
- If the link to a new entry cannot be saved, or you edit the node while it is being hydrated, the new entry is removed again so a retry does not leave duplicates. If it cannot be removed (for example because you switched Vaults mid-way), you are told which unlinked entry to delete by hand before trying again. If some Act I nodes cannot be saved, the batch says how many and why. A node whose Vault entry was deleted shows a warning and can be hydrated again.

### Exporting Adventure JSON v1 & Playing Full Modules

Generated scenarios and Adventure Canvases can be compiled directly on your device into a validated **Adventure JSON v1** module (`.adventure.v1.json`):

- **Export .v1.json:** Downloads a validated `.adventure.v1.json` file straight to your device for offline backup, sharing, or importing into another Vault. Export works in Guest mode without signing in or modifying Vault storage.
- **Save & Play Full Module:** Saves the compiled module into your owner Vault's Adventure Library and opens **Adventure Mode** on a scene-aware start flow with GM secrets, NPC agendas, clues, and escalation kept hidden from player-facing recaps and narration.
- **Quick Start:** Inside the in-app Adventure Generator modal, **Play with Oracle (Quick Start)** still lets you jump straight into a lightweight session when you do not need the full module graph saved to your library.
- **Horizon safety:** If your draft still contains unexpanded Horizon nodes, they are recorded transparently as unexpanded Horizon sketches so nothing fabricated slips into play.
- **Existing sessions protected:** If another adventure is already active when you open **Adventure Mode**, Codex keeps your active playthrough untouched and lets you either keep the new module in your library or archive the current run first.
- **Public adventure & one-shot import:** Saving from the public adventure or one-shot generator opens an in-vault confirmation modal to review the target vault, parent entry, entity reuse, and spoiler shield before materialising the structured adventure graph.
