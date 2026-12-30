# Codex Cryptica Product & Feature Roadmap

This document maps the evolution of Codex Cryptica from its architectural foundations to its current decoupled Svelte/P2P capabilities, concluding with proposed future specifications.

---

## 🚀 Future Roadmap & Proposals

The following high-impact candidate specifications target performance, scaling, and multiplayer resilience in local-first environments.

### [IN PROGRESS] Oracle Adventure Mode

- **Target Area**: Oracle, campaign context, and local-first adventure sessions
- **Objective**: Close the loop between creating campaign material and playing with it by letting the Oracle run a system-light solo adventure grounded in the user's existing vault.
- **Vision**: Tracked in issue [#2278](https://github.com/eserlan/Codex-Cryptica/issues/2278). The issue remains the product vision and roadmap parent; each phase below should receive its own focused specification, acceptance criteria, branch, and pull request.
- **MVP boundaries**: The initial player is the vault owner playing solo while the Oracle acts as GM. Adventure inventions remain session-local until explicitly accepted into the vault. "Hidden" state means absent from the player-facing transcript and play surface, not encrypted from the vault owner. Multiplayer, system-specific automation, generator launch points, and saving discoveries are later phases.
- **Status**: Phase 1 shipped to staging (PR [#2311](https://github.com/eserlan/Codex-Cryptica/pull/2311) plus follow-up fixes; v0.32.0). Phase 2 shipped (specs/2306-adventure-phase-2-play-tools; v0.32.0). Phases 3–5 remain proposals.

#### Phase 1 — Solo Adventure Foundation ✅ Shipped

- Start, continue, end, and archive an adventure, with one effective active adventure per vault and preserved read-only recovery conflicts after an external restore.
- Keep normal Oracle chat and every adventure session isolated; Adventure continuity comes from bounded vault-local state supplied to stateless structured-generation calls, not retained provider conversations.
- Ground play in pinned campaign entities plus query-relevant vault retrieval.
- Persist the transcript, compact visible state, owner-hidden GM state, and source entity references with the vault so sessions survive refresh, backup, and restore.
- Require each completed model turn to return player-facing narration and schema-validated state changes; failed, cancelled, partial, or invalid turns must not mutate committed adventure state.
- Keep play-generated people, places, clues, and events provisional rather than feeding them into automatic entity discovery or canon.
- Support a system-light roll handoff: the Oracle states the uncertainty, stakes, dice expression, and outcome bands before waiting for the player to report an outcome or use a basic Codex Cryptica roll; persist a supplied result before resolution so retry never rerolls it.
- Keep committed active and archived sessions readable offline, preserve typed actions and recorded roll outcomes, and retry generation-dependent work after reconnection.

#### Phase 2 — Play Tools & Session Control ✅ Shipped

- Add richer optional dice presets, roll-history inspection, and lightweight resource tracking without turning the mode into a mandatory rules engine.
- Add session recap, visible-state inspection, and explicit correction controls.
- Add archive management such as rename, delete, search, duplicate, and explicit resume while keeping only one effective active adventure at a time.
- Improve context pinning, bounded transcript summarisation, lightweight opt-in resource tracking, and hidden-information leakage checks.
- Base further controls on friction observed in Phase 1 play rather than introducing a general rules engine.

#### Phase 3 — Play Generated Content

- Add reusable **Play with Oracle** entry points for adopted adventures, quests, dungeons, settlements, and locations.
- Initialize sessions through one shared adventure-session contract rather than generator-specific play modes.
- Pass premises and player-known material into visible context while placing adopted plot twists, secrets, and faction agendas into owner-hidden GM state.

#### Phase 4 — Grow the Campaign Through Play

- Detect provisional characters, locations, factions, items, quests, and lore created during play.
- Offer an explicit review-and-save flow before anything becomes canonical vault content.
- Link accepted entities and campaign consequences back to the originating adventure without rewriting rejected or still-hidden material.

#### Phase 5 — Shared & Deeper Play

- Explore human GM/co-GM workflows, player-facing guest sessions, and party or multi-character play.
- Establish real GM/player permissions and privacy boundaries before claiming secrecy from connected players.
- Add optional map/VTT awareness, lightweight trackers, and system-specific helpers without making a full rules engine mandatory.

#### Progression Gates

- Phase 1 must demonstrate a coherent scripted 30-turn session, reliable reload/backup restore, offline-readable committed state, and separation between normal Oracle and adventure context.
- Phase 2 priorities should be driven by observed play-session friction and state-correction needs.
- Phase 3 starts after the adventure initialization and persisted session contracts are stable.
- Phase 4 starts after the boundary between provisional session material and canonical vault content is tested and trustworthy.
- Phase 5 requires a separate privacy, permissions, and host-authority design.

---

### [PROPOSED] Direct P2P Video Overlays

- **Target Area**: P2P Networking & VTT UI (`apps/web/src/lib/cloud-bridge/p2p/`)
- **Objective**: Extend the shipped session voice channel ([144-vtt-voice-chat](./144-vtt-voice-chat/spec.md)) with decentralized video, rendered as floating overlays on the tactical map view.
- **Details**: Voice shipped in v0.28.x as host-mixed hub-and-spoke audio over PeerJS media calls. Video remains proposed: adaptive frame rates, audio-only fallbacks, and floating Svelte 5 overlay components, transmitted over the same media-call infrastructure. Original feasibility analysis in [p2p_audio_video_analysis.md](./p2p_audio_video_analysis.md).

---

### [DRAFT] VTT Domain Extraction

- **Target Area**: VTT stores & services (`apps/web/src/lib/stores/vtt/`, `apps/web/src/lib/cloud-bridge/p2p/`)
- **Objective**: Extract the VTT domain (session managers, token/grid/initiative logic, P2P handlers) into a standalone workspace package per Constitution Principle I.
- **Details**: Spec drafted in [1661-extract-vtt-domain](./1661-extract-vtt-domain/spec.md); implementation not started. The voice-chat code (144) deliberately stayed in `apps/web` pending this extraction.

---

### [PROPOSED] Voice Chat Enhancements

- **Target Area**: Session voice channel (`apps/web/src/lib/cloud-bridge/p2p/voice/`)
- **Objective**: Quality-of-life follow-ups to the shipped voice channel, tracked in issue #1757.
- **Details**: Speaking indicators, per-participant volume sliders, and device selection. Out of scope for the initial release of [144-vtt-voice-chat](./144-vtt-voice-chat/spec.md).

---

### [DRAFT] LLM Model Registry & Provider Resolver

- **Target Area**: `oracle-proxy` Cloudflare Worker (`apps/workers/oracle-proxy/`)
- **Objective**: Replace the Worker's hardcoded, Gemini-only forwarding with a central model registry, a provider-neutral resolver, and provider adaptors (Gemini + OpenAI-compatible), adding GPT-5.6 Luna as a selectable low-cost model.
- **Details**: Backend-plumbing slice of issue [#2049](https://github.com/eserlan/Codex-Cryptica/issues/2049). Spec drafted in [153-llm-model-registry](./153-llm-model-registry/spec.md); implementation not started. Deliberately excludes any UI, persistence, or admin config — see the follow-up entry below.

---

### [PROPOSED] LLM Model Selection UI & Admin Config

- **Target Area**: Generator/editor UI (`apps/web/src/lib/`) and `oracle-proxy` admin config
- **Objective**: Let authenticated users pick a model tier (Fast/Creative/Deep) for generators and content revision, persist the choice, and let admins configure defaults and availability per tier.
- **Details**: Follow-up slice of issue [#2049](https://github.com/eserlan/Codex-Cryptica/issues/2049), building on [153-llm-model-registry](./153-llm-model-registry/spec.md). No spec drafted yet — depends on the registry/resolver landing first.

---

## 🏛️ Historical Roadmap & Release Timeline

### v0.40.0 — The Galleries, Solo Play & Phone Update (2026-12-30)

- **Highlights**: Multi-image entity galleries with roles, provenance and per-image visibility; context-aware image prompt enrichment with a status banner; solo adventure play controls (latest-turn undo, edit & re-run, regenerate, play clock, fog-of-war scenario map, pre-launch character picker) and a zero-login play route from shared adventures with a GM spoiler shield; phone layouts for Table, Settings and Zen reading with folding bars; the main graph drawn with Three.js; and cloud backup media fixes. The ChatGPT connection ships switched off (`chatBridge`).
- **Associated Specifications**:
  - Three.js graph renderer (`#6612`, `specs/6612-three-graph-features/`, ADR 023)
  - Multi-image galleries (`#6598`) and image prompt enrichment (`#6584`)
  - Adventure play and share funnel (`#6424`, `#6450`)

### v0.39.0 — The Adventure Canvas & Alien Worlds Update (2026-12-18)

- **Highlights**: Adventure Canvas live play state (status pills cycling Undiscovered → Active → Resolved → Burned, outcome notes, guest redaction) with an escalation clock and Prep Next Act expansion that preserves play state; alien race artwork via creature-style visual cues, a monster artwork subject, and vault portrait matching by body plan and homeworld; highlighted links in shared generator results.
- **Associated Specifications**:
  - Adventure Canvas play state & escalation (`#6028`, `specs/6028-adventure-canvas-play-state/`)
  - Alien race visual cues (`#6062`, `specs/alien-race-visual-cues/mini-spec.md`)

### v0.38.0 — The Story, Graph & Craft Update (2026-12-08)

- **Highlights**: Major visual quality, IA, and usability wave across the entire app (clean cold welcome & above-the-fold CTAs, compact icon-only Guided Mode core rail, slim Campaign Home with Resume Active Play & Open Threads, Entity Side Panel & mobile tab clipping fixes, raw wikilink & copy cleanup, Canvas/Map/Timeline empty states, and refined Table completeness audit); large-scale graph legibility (default edge-label culling, mid-zoom node-label collision culling, focus/dim contrast, fast Fit, F/G shortcuts); immersive AI GM presentation (narrative-first typography, widescreen location cards & portrait-aspect NPC/monster cards, scene dividers, 390px one-tap play bar, resume summary, and Promote to Vault in wrap-up); task-oriented `/explore` with `/tools` vs `/generators` separation, contextual post-import next actions, and mobile generator quick-roll CTA; Lore Oracle topic-anchor follow-ups & read-only adventure context; and operator admin console with artwork curation.
- **Associated Epics & Assessments**:
  - Visual Quality & Task-Oriented IA (`#5424`, [`docs/ia/final-rescore-2026-12.md`](../docs/ia/final-rescore-2026-12.md))
  - Graph Legibility at Scale (`#5426`)
  - AI GM Presentation & Immersion (`#5427`)
  - Usability & Look-and-Feel Assessment (`#5620`–`#5627`, [`docs/usability-look-feel-assessment-2026-12-06.md`](../docs/usability-look-feel-assessment-2026-12-06.md))

### v0.37.0 — The Living World & AI GM Update (2026-11-13)

- **Highlights**: Major solo adventure AI GM upgrades (rolling story memory, place tracking, vault genre awareness, stall nudges, forgiving turn recovery, and quick header access for situations and rumours); living-world exploration with concurrent scenarios, event-driven world time, scenario pressure, contextual rumours, emerging-leads journal, ready-made adventure starts, and reviewable vault canon promotion with location linking; seeded hex region generation with preview and undo; the Biome Explorer with reusable biome profiles; Business/Enterprise and staged Villain generators plus Quick Names; adjustable dice pools on stat sheets; and unified, text-first entity views.
- **Associated Specifications**:
  - [adventure-gm-memory](./adventure-gm-memory/spec.md) (GM rolling story notes and place tracking)
  - [4715-early-actionable-opportunities](./4715-early-actionable-opportunities/spec.md) (Early actionable opportunities)
  - [4530-world-time-scenario-pressure](./4530-world-time-scenario-pressure/spec.md) (World time and scenario pressure)
  - [4531-contextual-rumours](./4531-contextual-rumours/spec.md) (Contextual rumour and opportunity discovery)
  - [4532-emerging-leads-journal](./4532-emerging-leads-journal/spec.md) (Emerging leads adventure journal)
  - [4533-progressive-elaboration](./4533-progressive-elaboration/spec.md) (Progressive scenario elaboration)
  - [4534-ready-made-adventure-start](./4534-ready-made-adventure-start/spec.md) (Ready-made adventure start)
  - [4535-vault-canon-promotion](./4535-vault-canon-promotion/spec.md) (Reviewable vault canon promotion)
  - [4537-free-world-exploration](./4537-free-world-exploration/spec.md) (Free world exploration lifecycle)
  - [4572-adventure-world-retrieval](./4572-adventure-world-retrieval/spec.md) (Adventure world retrieval)
  - [4573-concurrent-scenarios](./4573-concurrent-scenarios/spec.md) (Concurrent scenarios)
  - [4659-hex-region-generation](./4659-hex-region-generation/spec.md) (Seeded hex region generation)
  - [180-biome-explorer](./180-biome-explorer/spec.md) (Biome Explorer)
  - [180-business-enterprise-generator](./180-business-enterprise-generator/spec.md) (Business & Enterprise generator)
  - [3159-adjustable-dice-pools](./3159-adjustable-dice-pools/spec.md) (Adjustable dice pools)
  - [179-in-app-feedback](./179-in-app-feedback/spec.md) (In-app feedback)

### v0.36.0 — The Adventure Crafting & Play Update (2026-10-19)

- **Highlights**: A staged One-Shot Adventure Builder with playability checks and repairs; dungeon, point crawl, tome, and staged Adventure Idea generators; solo hexcrawl exploration with journal capture and expanded solo-play tools; Tales of the Valiant character sheets, text stat block import, and encounter guidance; reusable entity sheets and a Shop/Merchant sheet with stock, player catalogue, and confirmed trades; Cif-guided onboarding and contextual tips; and expanded RPG guidance for GMs and solo players.
- **Associated Specifications**:
  - [171-solo-map-play](./171-solo-map-play/spec.md) (Solo map exploration and journal capture)
  - [172-solo-session-entry](./172-solo-session-entry/spec.md) (Solo session entry points)
  - [173-solo-play-loop](./173-solo-play-loop/spec.md) (Solo play loop)
  - [174-solo-oracle-threads](./174-solo-oracle-threads/spec.md) (Oracle threads and journal controls)
  - [175-cif-guided-onboarding](./175-cif-guided-onboarding/spec.md) (Cif-guided onboarding)
  - [176-cif-contextual-tips](./176-cif-contextual-tips/spec.md) (Cif contextual tips)
  - [177-point-crawl-generator](./177-point-crawl-generator/spec.md) (Point crawl generator)
  - [178-hex-crawl-mode](./178-hex-crawl-mode/spec.md) (Hex crawl mode)
  - [145-dungeon-structural-builder](./145-dungeon-structural-builder/spec.md) (Dungeon structure and delve)
  - [146-adventure-idea-generator](./146-adventure-idea-generator/spec.md) (Adventure Idea generator)
  - [1825-dungeon-idea-generator](./1825-dungeon-idea-generator/spec.md) (Dungeon and Delve generator)
  - [4133-staged-dungeon-generation](./4133-staged-dungeon-generation/plan.md) (Staged dungeon generation)
  - [4135-staged-adventure-idea](./4135-staged-adventure-idea/plan.md) (Staged Adventure Idea generation)
  - [3948-tov-generator-mechanics](./3948-tov-generator-mechanics/spec.md) (Tales of the Valiant generator mechanics)
  - [3949-tov-encounter-guidance](./3949-tov-encounter-guidance/spec.md) (Tales of the Valiant encounter guidance)
  - [3951-tov-discovery-and-help](./3951-tov-discovery-and-help/spec.md) (Tales of the Valiant onboarding and help)
  - [4192-tov-statblock-import](./4192-tov-statblock-import/spec.md) (Tales of the Valiant stat block import)
  - [149-reusable-stat-sheets](./149-reusable-stat-sheets/spec.md) (Reusable entity sheets)
  - [160-solo-adventure-mode](./160-solo-adventure-mode/spec.md) (Solo adventure mode)

### v0.35.0 — The Hexcrawl & Cif Update (2026-10-06)

- **Highlights**: Overland hexcrawl maps with token snapping and hex fog of war; the Cif help assistant with screen-aware retrieval, quick prompts and full Help registry coverage; multiple calendar eras with epoch year numbering; community-aware graph layout with group backgrounds and per-connection hiding; culture-aware AI names and theme-to-genre mapping for generators; community template directory links; mobile touch-target and typography pass; map image error recovery and vault-wide Campaign Label rename/delete.
- **Associated Specifications**:
  - [170-hex-crawling-maps](./170-hex-crawling-maps/spec.md) (Hex crawling maps)
  - [169-calendar-eras](./169-calendar-eras/spec.md) (Calendar eras)
  - [3427-contextual-ai-help-assistant](./3427-contextual-ai-help-assistant/spec.md) (Cif help assistant)

### v0.34.0 — The Session Journal & Reports Update (2026-09-29)

- **Highlights**: The Session Journal (a running record reachable from every view, with formatted notes and live preview, editing and reordering, automatic capture of rolls, draws and table results, and promotion of journal content to vault entities); Entity Reports generated from canvas, graph or table selections and saved as editable Note entities; Entity Templates as a vault setting (built-in, legacy-file and user templates, per-type defaults, a markdown editor, import/export, a compact Table Card NPC template, and Oracle revision that follows the chosen template); expandable individual-dice breakdowns across roll tables, the journal, stat sheets and solo adventures, plus multi-die keep-highest/lowest table formulas; canvas entity-card variants with faction rosters and member galleries; saved graph views that keep their layout; delta-based Cloud Backup with attach-to-existing; and the AI-assisted Session Prep Builder.
- **Associated Specifications**:
  - [163-session-journal](./163-session-journal/spec.md) (Session Journal)
  - [166-canvas-entity-reports](./166-canvas-entity-reports/spec.md) (Canvas, graph and table entity reports)
  - [167-entity-template-management](./167-entity-template-management/spec.md) (Entity template management)
  - [162-cc-cloud-backup](./162-cc-cloud-backup/spec.md) (Delta uploads and attach-to-existing backup)

### v0.33.0 — The Generators & Campaign Craft Update (2026-09-24)

- **Highlights**: A wider public and in-app generator library (rumours, heists, constellations, personality, holidays and festivals, and superhero stories); easier generator discovery with categories, favourites, and quick search; the local-first My Stuff library with shareable and remixable creations; automatic vault sync when Cloud Save is enabled; dedicated Pirate & High Seas and Starship campaign content packs plus the Superhero theme; the AI RPG Idea Developer; partner-generator handoffs; new system-neutral and system-aware RPG guides; and search across Explore.
- **Associated Specifications**:
  - [131-in-app-rpg-generators](./131-in-app-rpg-generators/spec.md) (In-app campaign generators)
  - [137-standalone-generator-session-hub](./137-standalone-generator-session-hub/spec.md) (Standalone generator results and sessions)
  - [155-genre-system-landing-pages](./155-genre-system-landing-pages/spec.md) (Public genre and system landing pages)
  - [162-cc-cloud-backup](./162-cc-cloud-backup/spec.md) (Cloud Save and vault backup)
  - [139-public-world-directory](./139-public-world-directory/spec.md) (Public discovery and search foundations)
  - [2336-smart-deterministic-generators](./2336-smart-deterministic-generators/plan.md) (Generator foundations)

### v0.32.0 — The Solo Adventure & Cloud Backup Update (2026-09-03)

- **Highlights**: Solo Adventure Mode (Oracle-run GM sessions, live transcript, dice/tools drawer), opt-in encrypted CC Cloud vault backup, an auto-matched vector silhouette library for portrait-less entities, a Random Tables & Card Decks toolset with chat-inline rolls and import/export, a VTT overhaul (tile deck restock, inline notes, adjustable sidebar, per-player Token Vision fog of war), several new offline-capable generators (BBEG/villain, star system, artifact, minor magic item, creature, encounter, social hub), reusable stat sheet presentations, and Markdown table paste/editing in entity content.
- **Associated Specifications**:
  - [160-solo-adventure-mode](./160-solo-adventure-mode/spec.md) (Solo Adventure Foundation)
  - [2306-adventure-phase-2-play-tools](./2306-adventure-phase-2-play-tools/spec.md) (Play Tools & Session Control)
  - [162-cc-cloud-backup](./162-cc-cloud-backup/spec.md) (Opt-in CC Cloud vault backup)
  - [2672-vault-silhouette-library](./2672-vault-silhouette-library/plan.md) (Vector silhouette catalogue, R2-served)
  - [2526-vtt-tile-deck-notes-ux](./2526-vtt-tile-deck-notes-ux/plan.md) (VTT tile deck & notes UX overhaul)
  - [2336-smart-deterministic-generators](./2336-smart-deterministic-generators/plan.md) (Deterministic NPC/faction/social-hub generators)
  - [152-stat-sheet-templates](./152-stat-sheet-templates/spec.md) (Reusable stat sheet presentations)

### v0.31.0 — The Guided Worldbuilding Update (2026-07-30)

- **Highlights**: Guided Mode workflow assistance dynamically analyzing vault state for structural recommendations and lore gaps; Quick Start onboarding wizard for campaign theme selection and seed constellation generation; Intent-Driven Entity Creator drafting grounded entities based on narrative intent; pre-connected Starter Constellations providing instant world depth; and non-intrusive workspace banners with contextual recommendations.
- **Associated Specifications**:
  - [148-guided-mode-quickstart](./148-guided-mode-quickstart/spec.md) (Guided Mode & Quick Start, 2026-07-30)

### v0.30.0 — The Dungeon & Delve Update (2026-07-28)

- **Highlights**: The Dungeon / Delve Idea Generator, building coherent explorable locations across all CC world themes around a purpose→history→current state→conflict→signature feature chain, with key areas, factions, hazards, a central secret, and hooks; the companion Dungeon & Delve Structural Builder turning a generated delve into a room-by-room map with connections, loops, and hidden routes on an interactive canvas; Layered Art Direction v2 (faction-inherited visual identity, a stature/scale axis, canon-preserving subject compression); a redesigned first-run onboarding tour and Getting Started hub; CIF Mechanical Importer Phase 2 (ZIP packages with image assets); Thread Weaver/Scabard import support with a migration guide; and mobile entity image uploads.
- **Associated Specifications**:
  - [1825-dungeon-idea-generator](./1825-dungeon-idea-generator/spec.md) (Dungeon / Delve Idea Generator, 2026-07-25)
  - [145-dungeon-structural-builder](./145-dungeon-structural-builder/spec.md) (Dungeon & Delve Structural Builder, 2026-07-26)

### v0.29.0 — The Voice & Lineage Update (2026-07-19)

- **Highlights**: In-app group voice chat for live sessions (host-mixed hub-and-spoke audio over PeerJS with mute controls and a participant roster); the CIF Mechanical Importer Phase 1 text-only core; a full Family Tree view for characters (zoom, full-screen, relation categories) extended by the multi-generation Lineage view with relationship alias normalization and sibling auto-linking; the Language (conlang profile) Generator with vault grounding and genre-following themes; copyright/fan-content notices with report intake and suspension sidecars for public worlds; the Entity Table/List view with guest-mode filters and deep-link hardening; theme bestiaries and creature catalogue packs in the importer; the discoverable Public World Directory with search and filtering; and the Entity Timeline tab in the detail panel. Internals: duplication cleanup epic (shared utils, `ModalShell`, retry helpers, DRY rule in constitution v1.3.0) and injected `Clock`/runtime dependencies across services.
- **Associated Specifications**:
  - [144-vtt-voice-chat](./144-vtt-voice-chat/spec.md) (Session voice channel, 2026-07-19)
  - [143-cif-importer](./143-cif-importer/spec.md) (CIF Mechanical Importer Phase 1, 2026-07-16)
  - [142-lineage-view](./142-lineage-view/spec.md) & [1702-family-tree-view](./1702-family-tree-view/spec.md) (Family tree and full lineage views, 2026-07-15/16)
  - [1660-worlds-copyright-notice](./1660-worlds-copyright-notice/spec.md) (Copyright and fan-content notices, 2026-07-10)
  - [141-language-generator](./141-language-generator/spec.md) (Conlang profile generator, 2026-07-05)
  - [140-entity-table-view](./140-entity-table-view/spec.md) (Entity Table/List view, 2026-07-02)
  - [139-public-world-directory](./139-public-world-directory/spec.md) (Public World Directory, 2026-06-30)
  - [138-bestiary-creature-packs](./138-bestiary-creature-packs/spec.md) (Theme bestiaries and creature packs, 2026-06-29)
  - [136-entity-timeline](./136-entity-timeline/spec.md) (Entity Timeline tab, 2026-06-24)

### v0.28.0 — Share Your World with Guests (2026-06-22)

- **Highlights**: Read-only shareable world links that work even when the GM is offline, backed by published guest vault snapshots on Cloudflare R2; automatic exclusion of GM-only notes, art direction, and hidden-content links from shared worlds; background publishing with progress; a single Settings surface to copy links, update visibility, or unpublish; and device-local guest history of recently visited worlds.
- **Associated Specifications**:
  - [135-guest-vault-r2](./135-guest-vault-r2/spec.md) (Published guest vault snapshots via Cloudflare R2)

### v0.27.0 — The Themed Generators & World Chronology Update (2026-06-22)

- **Highlights**: Full calendar and agenda chronology view (mobile swipe navigation, year-wheel picker, double-click-to-create events); themed generator hubs and content packs for Western, Steampunk, Lancer, Space Opera, Optimistic Sci-Fi, Cyberpunk, and Vampire settings via nested `/generators/[theme]` routes; a dedicated Entity Explorer desktop workspace with navigation history and keyboard shortcuts; entity revision through the Gemini Interactions API; new/enhanced world textures and an authentic Pip-Boy CRT theme; and a re-engineered graph load pipeline (`LoadPhase` state machine + typed `LayoutRequest`) with a graph-controls/footer overlap fix.
- **Associated Specifications**:
  - [132-calendar-agenda-view](./132-calendar-agenda-view/spec.md) (World chronology calendar and agenda view)
  - [133-entity-explorer-layout](./133-entity-explorer-layout/spec.md) (Entity Explorer desktop workspace)
  - [134-entity-navigation-history](./134-entity-navigation-history/spec.md) (Entity navigation history and shortcuts)

### v0.26.4 — The In-App Campaign Generator Update (2026-06-14)

- **Highlights**: Themed RPG campaign generators moved fully in-app with a standalone generator Session Hub for saving, resuming, and importing generated sessions; generator hub UX and quality improvements; and the SEO consolidation content push with competitor import landing pages.
- **Associated Specifications**:
  - [131-in-app-rpg-generators](./131-in-app-rpg-generators/spec.md) (In-app themed RPG campaign generators)
  - [137-standalone-generator-session-hub](./137-standalone-generator-session-hub/spec.md) (Standalone Generator Session Hub)

### v0.26.3 — The Grounded Context-Aware Entity Creator Update (2026-05-30)

- **Highlights**: Branch campaign settings organically using a new 'Generate Related' action that gathers the active entity and its first-degree graph neighbors to draft grounded entities, with outline templates integration, adaptive relationship suggestions, and automatic directed back-linking in the vault. Default entity templates with vault-level `.cc/templates/{type}.md` overrides shipped in the same window.
- **Associated Specifications**:
  - [127-context-aware-entity-generator](./127-context-aware-entity-generator/spec.md) (Grounded context-aware related entity creator, adaptive suggestions, and directed connection back-linking)
  - [123-entity-templates](./123-entity-templates/spec.md) (Default entity templates with local overrides, 2026-05-28)

### v0.26.2 — The Vault Save Confidence & Chronology Quality Update (2026-05-26)

- **Highlights**: Silent validation of local directory permission on app startup to prevent intrusive picker prompts, direct UI action to grant permissions, a 3-second transient visual confirmation for folder saves, and a non-blocking 5-second save-drain timeout when switching vaults.
- **Associated Specifications**:
  - [121-vault-load-save-confidence](./121-vault-load-save-confidence/spec.md) (Vault folder operations clarity, safety, and permission recovery)

### v0.26.1 — The Nested Entities & Explorer Polish Update (2026-05-26)

- **Highlights**: Deep folder tree nesting up to 8 levels, fully re-engineered native drag-and-drop workspace organization with cycle validation and dedicated root drop zone, inline subfolder/child entity creation, standard list item layout ARIA accessibility restructure, and cache reload persistence.
- **Associated Specifications**:
  - [120-explorer-nested-entities](./120-explorer-nested-entities/spec.md) (Logical parent-child nesting, inline creation, re-parenting, and drag-and-drop mechanics)

### v0.26.0 — The Multi-Sensory & Interactive Chronology Update (2026-05-25)

- **Highlights**: Fully voiced entity quotes (Sound Bites) via Gemini 2.5 Flash Preview with 28 voices, real-time audio broadcasting, P2P image sharing and lightbox sync, tactile scroll-wheel timeline picker, and relationship graph important node markers.
- **Associated Specifications**:
  - [116-scroll-wheel-date-picker](./116-scroll-wheel-date-picker/spec.md) (Tactile scroll-wheel date picker)
  - [118-graph-important-label](./118-graph-important-label/spec.md) (Graph important node markers and indicators)
  - [119-sound-bite](./119-sound-bite/spec.md) (Interactive Sound Bite generation and customization)
  - [119-show-entity-image](./119-show-entity-image/spec.md) (Real-time P2P host-to-guest image sharing and lightbox)

### v0.25.1 — The Autotagging & Search Autocomplete Update (2026-05-24)

- **Highlights**: Automatic temporal autotagging for historical entities, optimized search input tag autocomplete, and intelligent re-triggering of label selectors.
- **Associated Specifications**:
  - [112-autotag-entities-end-date](./112-autotag-entities-end-date/spec.md) (Historical temporal entity autotagging)

### v0.25.0 — The Art Direction Update (2026-05-23)

- **Highlights**: Deterministic default Art Direction for AI image generation across Oracle entity/chat draw flows and front page cover art. The resolver now applies entity-specific art direction, normal user-authored art direction content, category composition defaults, active theme Default Art Style, and a global Codex Cryptica fallback. Category defaults tailor composition for characters, creatures, locations, items, factions, events, notes, and world covers, while `/draw` category hints fill gaps without overriding matched entity metadata. Custom art direction remains lore-native through ordinary notes/entities rather than a dedicated settings editor.
- **Associated Specifications**:
  - [115-default-art-prompts](./115-default-art-prompts/spec.md) (Default art prompt resolver, category/theme defaults, draw-command category hints, and lore-native art direction content)

### v0.24.0 — The Dual-Layer Theming & Chrome Stabilization Update (2026-05-23)

- **Highlights**: Separate global app appearance layers (neutral light, neutral dark, and system matching device preferences) and vault-specific world theme genre layers. Fully neutralized, stable, and texture-free app chrome (headers, sidebar panels, settings screens, and status indicators) that remains consistent when changing or previewing campaign genres, with strict color/font isolation for all chrome controls. Support for dynamic light and dark counterpart resolution for all 10 selectable world themes.
- **Associated Specifications**:
  - [113-neutral-world-theming](./113-neutral-world-theming/plan.md) (Dual-layer app appearance and world themes with stable chrome controls)

### v0.23.0 — The Animated Transitions & State Persistence Update (2026-05-22)

- **Highlights**: Animated entity detail panel opening (scaling/translating from click location), native bottom sheet panel transitions on mobile viewports, seamless content cross-fading on internal details navigation, graph node selection pulse animations, and vault-scoped browser state persistence and layout restoration.
- **Associated Specifications**:
  - [110-animate-node-opening](./110-animate-node-opening/spec.md) (Entity detail panel and graph node selected transitions)
  - [114-app-state-persistence](./114-app-state-persistence/spec.md) (Browser state persistence and layout restoration)

### v0.22.0 — The Spatial & Scratchpad Update (2026-05-22)

- **Highlights**: QuickNote scratchpad, AI-driven entity synthesis/elevation, full Svelte 5 Rune conversion, progressive background search worker, and decoupled P2P network services.
- **Associated Specifications**:
  - [097-oracle-executor-decoupling](./097-oracle-executor-decoupling/spec.md) (Command-specific Oracle executors and faster command routing)
  - [098-p2p-host-service-decoupling](./098-p2p-host-service-decoupling/spec.md) (Host service split into transport, dispatcher, and handlers)
  - [099-map-session-decomposition](./099-map-session-decomposition/spec.md) (Map session store split into focused managers)
  - [100-guest-service-decoupling](./100-guest-service-decoupling/spec.md) (Guest service split into transport, dispatcher, and handlers)
  - [101-ui-store-decoupling](./101-ui-store-decoupling/spec.md) (UI store split into focused per-feature stores)
  - [102-oracle-store-decoupling](./102-oracle-store-decoupling/spec.md) (Oracle store facade backed by focused reactive managers)
  - [103-map-page-decomposition](./103-map-page-decomposition/spec.md) (Map page controller/store decomposition)
  - [104-peerjs-connection-manager](./104-peerjs-connection-manager/spec.md) (Centralized PeerJS lifecycle, handshake, heartbeat, and retry state machine)
  - [105-p2p-transport-integration](./105-p2p-transport-integration/spec.md) (Host/guest service integration and reactive connection status UI)
  - [106-progressive-worker-search](./106-progressive-worker-search/spec.md) (Background search indexing via Comlink/Web Workers)
  - [108-rune-hardening](./108-rune-hardening/spec.md) (Full Svelte 5 Rune conversion for all apps/web stores)
  - [109-quicknote-scratchpad](./109-quicknote-scratchpad/spec.md) (QuickNote scratchpad and AI elevation)
- **Related Non-Spec Work**:
  - Oracle `ChatMessage` controller extraction and [chat message decomposition analysis](../docs/CHAT_MESSAGE_ANALYSIS.md)
  - Speckit command and skill restoration across `.gemini`, `.agents`, `.claude`, `.qwen`, and `.specify`

### v0.21.0 — The Mobile Ergonomics Update (2026-04-26)

- **Highlights**: Compact mobile menus, real-time campaign-level entity counts, keyless AI node merging.
- **Associated Specifications**:
  - [092-approve-draft-entities](file:///home/espen/proj/Codex-Arcana/specs/092-approve-draft-entities/spec.md) (Draft approvals)
  - [095-ai-regen-button](file:///home/espen/proj/Codex-Arcana/specs/095-ai-regen-button/spec.md) (Inline AI regeneration drafts)
  - [096-gdrive-cloud-sync](file:///home/espen/proj/Codex-Arcana/specs/096-gdrive-cloud-sync/spec.md) (Cloud sync reliability)

### v0.20.0 — The Aesthetic Graph Update (2026-04-21)

- **Highlights**: Themed, color-tinted nodes, tighter graph cluster layouts, compact zen writing panel.
- **Associated Specifications**:
  - [049-theme-based-jargon](file:///home/espen/proj/Codex-Arcana/specs/049-theme-based-jargon/spec.md) (Contextual themes)
  - [071-zenmode-refactor](file:///home/espen/proj/Codex-Arcana/specs/071-zenmode-refactor/spec.md) (Streamlined text interfaces)
  - [080-fantasy-theme-refresh](file:///home/espen/proj/Codex-Arcana/specs/080-fantasy-theme-refresh/spec.md) (Fantasy visual overhaul)

### v0.19.0 — The Discovery Update (2026-04-16)

- **Highlights**: Support for multiple entity aliases, adjustable sidebar layout, multi-label explorer filters.
- **Associated Specifications**:
  - [088-adjustable-sidebars](file:///home/espen/proj/Codex-Arcana/specs/088-adjustable-sidebars/spec.md) (Layout flexibility)
  - [090-entity-aliases](file:///home/espen/proj/Codex-Arcana/specs/090-entity-aliases/spec.md) (Alias search indexing)

### v0.18.0 — The Tactical Explorer Update (2026-04-16)

- **Highlights**: Collapsible label-grouped sections, VTT sidebar integrated entity lists, token drag-and-drop.
- **Associated Specifications**:
  - [069-pop-out-help-window](file:///home/espen/proj/Codex-Arcana/specs/069-pop-out-help-window/spec.md) (Popouts)
  - [084-label-grouped-explorer](file:///home/espen/proj/Codex-Arcana/specs/084-label-grouped-explorer/spec.md) (Explorer structure)
  - [085-vtt-entity-list](file:///home/espen/proj/Codex-Arcana/specs/085-vtt-entity-list/spec.md) (VTT workspace list)

### v0.17.0 — The Playable Tabletop Update (2026-04-14)

- **Highlights**: Interactive tactical VTT encounters, peer-to-peer zero-setup multiplayer sync, alegreya typography, in-app changelog alerts.
- **Associated Specifications**:
  - [079-vtt-light](file:///home/espen/proj/Codex-Arcana/specs/079-vtt-light/spec.md) & [081-in-app-changelog](file:///home/espen/proj/Codex-Arcana/specs/081-in-app-changelog/spec.md)
  - [098-p2p-host-service-decoupling](file:///home/espen/proj/Codex-Arcana/specs/098-p2p-host-service-decoupling/spec.md) & [100-guest-service-decoupling](file:///home/espen/proj/Codex-Arcana/specs/100-guest-service-decoupling/spec.md) (Multiplayer backbone)

### v0.16.0 — The Living Hub Update (2026-04-03)

- **Highlights**: Living hub dashboard, pinned note pins, traditional focus editing view, free AI Oracle tiers.
- **Associated Specifications**:
  - [075-free-oracle-use](file:///home/espen/proj/Codex-Arcana/specs/075-free-oracle-use/spec.md) (AI usage settings)
  - [077-vault-front-page](file:///home/espen/proj/Codex-Arcana/specs/077-vault-front-page/spec.md) (Dashboard)
  - [078-entity-traditional-view](file:///home/espen/proj/Codex-Arcana/specs/078-entity-traditional-view/spec.md) (Traditional explorer layout)

### v0.15.0 — The Spatial Canvas Update (2026-03-25)

- **Highlights**: Infinite node positioning canvases, 3D die roller with history, dockable help documentation.
- **Associated Specifications**:
  - [061-spatial-canvas](file:///home/espen/proj/Codex-Arcana/specs/061-spatial-canvas/spec.md) (Canvas coordinate engine)
  - [066-die-rolling](file:///home/espen/proj/Codex-Arcana/specs/066-die-rolling/spec.md) (Fair randomization engine)
  - [076-add-canvas-context-menu](file:///home/espen/proj/Codex-Arcana/specs/076-add-canvas-context-menu/spec.md) (Canvas integrations)

### v0.14.0 — The Robust Storage Update (2026-03-15)

- **Highlights**: OPFS file structures, Dexie metadata database caching, campaign-switching, bidirectional GDrive sync.
- **Associated Specifications**:
  - [039-multi-campaign-switch](file:///home/espen/proj/Codex-Arcana/specs/039-multi-campaign-switch/spec.md) (Vault separation)
  - [059-robust-local-sync](file:///home/espen/proj/Codex-Arcana/specs/059-robust-local-sync/spec.md) (File sync logic)
  - [073-dexie-entity-store](file:///home/espen/proj/Codex-Arcana/specs/073-dexie-entity-store/spec.md) (Dexie storage caching)
  - [093-directional-vault-sync](file:///home/espen/proj/Codex-Arcana/specs/093-directional-vault-sync/spec.md) & [096-gdrive-cloud-sync](file:///home/espen/proj/Codex-Arcana/specs/096-gdrive-cloud-sync/spec.md) (Sovereign sync)

### v0.13.0 — The Oracle Ascension Update (2026-03-01)

- **Highlights**: Chat commands, proactive relationship proposers, AI image generation, intelligent PDF importer.
- **Associated Specifications**:
  - [011-oracle-image-gen](file:///home/espen/proj/Codex-Arcana/specs/011-oracle-image-gen/spec.md) (DALL-E / Imagen integration)
  - [031-import-file-content](file:///home/espen/proj/Codex-Arcana/specs/031-import-file-content/spec.md) & [046-import-state-management](file:///home/espen/proj/Codex-Arcana/specs/046-import-state-management/spec.md) (Import registries)
  - [040-connections-proposer](file:///home/espen/proj/Codex-Arcana/specs/040-connections-proposer/spec.md) & [044-oracle-chat-commands](file:///home/espen/proj/Codex-Arcana/specs/044-oracle-chat-commands/spec.md) (AI suggestions)

### v0.12.0 — The World Timeline Update (2026-02-15)

- **Highlights**: Event chronologies, item/location merging, rich-text markdown rendering improvements.
- **Associated Specifications**:
  - [026-world-timeline](file:///home/espen/proj/Codex-Arcana/specs/026-world-timeline/spec.md) (Timeline controls)
  - [030-rich-text-formatting](file:///home/espen/proj/Codex-Arcana/specs/030-rich-text-formatting/spec.md) (Marked engine tuning)
  - [041-node-merging](file:///home/espen/proj/Codex-Arcana/specs/041-node-merging/spec.md) (Duplicate resolution)

### v0.11.0 — The Advanced Graph Update (2026-02-01)

- **Highlights**: Player-side Fog of War rendering, orbital centering layout models, descriptive edge labels.
- **Associated Specifications**:
  - [032-central-node-orbit](file:///home/espen/proj/Codex-Arcana/specs/032-central-node-orbit/spec.md) (Orbit physics layout)
  - [033-connection-labels](file:///home/espen/proj/Codex-Arcana/specs/033-connection-labels/spec.md) (Cytoscape edge text)
  - [034-fog-of-war](file:///home/espen/proj/Codex-Arcana/specs/034-fog-of-war/spec.md) (Visibility toggles)

### v0.10.0 — The Customization Update (2026-01-15)

- **Highlights**: Custom nodes styling templates, visual label filters, clean distraction-free document views.
- **Associated Specifications**:
  - [027-node-read-mode](file:///home/espen/proj/Codex-Arcana/specs/027-node-read-mode/spec.md) (Reading layouts)
  - [028-styling-templates](file:///home/espen/proj/Codex-Arcana/specs/028-styling-templates/spec.md) (Custom graph visual schemes)
  - [029-entity-labeling](file:///home/espen/proj/Codex-Arcana/specs/029-entity-labeling/spec.md) (Entity metadata tags)

### v0.9.0 — The Oracle Intelligence Update (2026-01-01)

- **Highlights**: High-accuracy local RAG, context-aware AI lore retrieval, structured metadata mining.
- **Associated Specifications**:
  - [008-lore-oracle](file:///home/espen/proj/Codex-Arcana/specs/008-lore-oracle/spec.md) (AI agent configuration)
  - [019-oracle-rag-improvements](file:///home/espen/proj/Codex-Arcana/specs/019-oracle-rag-improvements/spec.md) (RAG precision scoring)
  - [022-oracle-data-parsing](file:///home/espen/proj/Codex-Arcana/specs/022-oracle-data-parsing/spec.md) (YAML block extractor)

### v0.8.0 — The Campaign Management Update (2025-12-15)

- **Highlights**: Campaign sharing links, interactive calendars, customizable entity categories.
- **Associated Specifications**:
  - [010-flexible-categories](file:///home/espen/proj/Codex-Arcana/specs/010-flexible-categories/spec.md) (Schema overrides)
  - [021-share-campaigns](file:///home/espen/proj/Codex-Arcana/specs/021-share-campaigns/spec.md) (Read-only campaign mirrors)
  - [045-campaign-date-picker](file:///home/espen/proj/Codex-Arcana/specs/045-campaign-date-picker/spec.md) (Interactive in-game calendar)

### v0.7.0 — The Graph Engine Update (2025-12-01)

- **Highlights**: Navigation minimaps, interactive sub-graph isolates, node removal safety handlers.
- **Associated Specifications**:
  - [012-minimap](file:///home/espen/proj/Codex-Arcana/specs/012-minimap/spec.md) (Miniature canvas tracker)
  - [014-graph-focus-mode](file:///home/espen/proj/Codex-Arcana/specs/014-graph-focus-mode/spec.md) (Focused node extraction)
  - [024-delete-nodes](file:///home/espen/proj/Codex-Arcana/specs/024-delete-nodes/spec.md) (Clean cascade deletions)

### v0.6.0 — The Search & Discovery Update (2025-11-15)

- **Highlights**: Superfast prefix and fuzzy indexing, fluid touch interface updates, large-graph layout performance.
- **Associated Specifications**:
  - [004-fuzzy-search](file:///home/espen/proj/Codex-Arcana/specs/004-fuzzy-search/spec.md) (Fuzzy lookup)
  - [009-mobile-ux-sync-feedback](file:///home/espen/proj/Codex-Arcana/specs/009-mobile-ux-sync-feedback/spec.md) (Sync signals)
  - [018-perf-improvements](file:///home/espen/proj/Codex-Arcana/specs/018-perf-improvements/spec.md) (Cytoscape viewport frame rates)

### v0.5.0 — The Foundations Update (2025-11-01)

- **Highlights**: Foundational text structures, sync triggers, primary cloud backups.
- **Associated Specifications**:
  - [001-core-entity-schema](file:///home/espen/proj/Codex-Arcana/specs/001-core-entity-schema/spec.md) (Core spec)
  - [002-svelte-sync-engine](file:///home/espen/proj/Codex-Arcana/specs/002-svelte-sync-engine/spec.md) (Reactive engine)
  - [003-gdrive-mirroring](file:///home/espen/proj/Codex-Arcana/specs/003-gdrive-mirroring/spec.md) (Primary Drive mirror)
