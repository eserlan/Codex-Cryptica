# NPC Background Field & Theme-Aware Ancestry Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In the NPC generators, non-species origin concepts (such as _Whistleblower_, _Homesteader_, _Colony-Born_, _Frontier Pioneer_, and _Vault Dweller_) are mixed into `npcThemeConfig.ancestries`, and the AI prompt combines race and backstory into a single `- **Ancestry**: race and background` line. Grounded human-only genres therefore show misleading "Ancestry" dropdowns full of occupations/origins, while multi-species and D&D NPC generators lack a dedicated optional **Background** field for _where a character came from before_. Separating **Background** into its own optional control and hiding **Ancestry** on human-only grounded themes (Option B) gives every genre a clean, non-overlapping origin control without breaking existing fantasy species support or artwork matching.

### Scope & Boundaries

- **In Scope**:
  - Classify the 14 NPC themes in `packages/generator-engine/src/public-npc-constants.ts` into 4 **human-only grounded** themes (`Modern Conspiracy`, `Western / Frontier`, `Pirate`, `Cosmic Horror`) and 10 **multi-species / lineage** themes (`Classic Fantasy`, `Vampire / Gothic Noir`, `Cyberpunk / Corporate`, `Sci-Fi / Space Opera`, `Optimistic Exploration Sci-Fi`, `Post-Apocalyptic`, `Steampunk`, `Lancer`, `Space Opera Resistance`, `Space Western`).
  - Clean leaked background/role items out of `npcThemeConfig.ancestries` across the 4 human-only themes (normalising to `["Human"]`) and affected multi-species themes, moving them to `backgrounds` and updating `NPC_ANCESTRY_TRAITS`.
  - Add curated, role-disjoint `npcThemeConfig.backgrounds` across all 14 themes (plus `npcConfig.backgrounds` using the D&D 2024 PHB core backgrounds that do not overlap with roles) and `NPC_BACKGROUND_TRAITS` in `public-npc-traits.ts`, wired as an optional `background` axis in `buildNpcSchema`.
  - Add optional `background?: string` and human-only ancestry omission to `NpcGeneratorOptions`, `ResolvedNpc`, `resolveNpc`, `buildNpcPrompt`, `parseNpcResponse`, `generateNpcLocal`, `generateNpcTableCardLocal`, and `generateNpcDossierLocal`.
  - Add optional `background` and theme-aware `race` visibility/reconciliation to the in-app `npc` generator (`campaign-generator-registry.ts`, `campaign-generator-local-constants.ts`, `campaign-generator-theme.ts`, `generator-option-rules.ts`, `GeneratorOptions.svelte`, `GeneratorConfigForm.svelte`).
  - Hide Ancestry on human-only themes and show the **Background** select (`Random / Any` default) on all themes in `RPGNPCFormFields.svelte` (`/generators/npc`, `/generators/[theme]/npc`, `/tools/dnd-npc-generator` redirect) and add the D&D 2024 **Background** select to `NPCFormFields.svelte` (`/generators/dnd-npc`), plus theme-switching resets and updated guides/defaults/random-idea wiring.
  - Keep `generator-artwork-subjects.ts` (`captureGenerator` / `generatorDemand`) clean when `ancestry` is omitted on human-only themes and ensure `background` never leaks raw text into demand or candidate payloads.
- **Out of Scope**:
  - Adding a new NPC preset catalogue or changing existing `NPC_PRESETS` (none currently set `ancestry`).
  - Adding a separate 15th theme pool to `npcThemeConfig` for `"Superhero / Comic Book"` (existing `random-idea.test.ts` explicitly tests its fallback to `npcConfig`).
  - Modifying `@codex/adventure-artwork-engine` vocabulary or portrait matching rules.
  - Adding full 5e/2024 stat blocks, feats, or equipment lists to `/generators/dnd-npc`.

### Acceptance Criteria

- [ ] `HUMAN_ONLY_NPC_THEMES` and `isHumanOnlyNpcTheme(theme)` identify exactly `Modern Conspiracy`, `Western / Frontier`, `Pirate`, and `Cosmic Horror`; `isHumanOnlyNpcThemeId(themeId)` resolves app theme IDs (`modern`, `western`, `pirate`, `cosmic_horror`, plus `_light`/`_dark` variants) via `themeIdToLabel`.
- [ ] All 14 themes define non-empty, role-disjoint `npcThemeConfig.backgrounds[theme]`; `Classic Fantasy` and `npcConfig.backgrounds` expose the 13 non-overlapping D&D 2024 core backgrounds (`Acolyte`, `Artisan`, `Charlatan`, `Criminal`, `Entertainer`, `Farmer`, `Guide`, `Hermit`, `Sage`, `Sailor`, `Scribe`, `Soldier`, `Wayfarer`); all 14 themes have 0 smart-schema constraint relaxations across all ancestries/backgrounds and seeds.
- [ ] For human-only themes, `buildNpcPrompt`, `generateNpcLocal` (both `dossier` and `table-card` modes), and in-app `npcPrompt` / `generateNpc` omit `- **Ancestry**:` / `- Ancestry/Race:` and `- race:` while rendering `- **Background**: <value>` in `### At a Glance` (and weaving `background` into local summary/prose); for multi-species themes, both `- **Ancestry**: <value>` and `- **Background**: <value>` appear cleanly.
- [ ] In `RPGNPCFormFields.svelte`, switching to a human-only theme hides `Choose their ancestry`, resets `ancestry` to `""` (`Random / Any`), and resets any known stale `background` from another theme to `""` while preserving user-authored custom values; switching to a multi-species theme shows `Choose their ancestry` (with `Random / Any` plus theme ancestries) and resets invalid known ancestries/backgrounds to `""`.
- [ ] In `NPCFormFields.svelte` (`/generators/dnd-npc`), `Choose their background` defaults to `""` (`Random / Any`), lists D&D 2024 core backgrounds with `Own option`, and randomises on `Surprise Me`.
- [ ] In `GeneratorConfigForm.svelte` / `GeneratorOptions.svelte`, selecting `npc` under a human-only `themeId` hides `Race`, shows `Background` (`Random / Any` default) and `Role`, reconciles known stale `race`/`background`/`role` values on theme change, and omits hidden `race` from submitted/prompted options.
- [ ] `captureGenerator` and `generatorDemand` succeed cleanly when `ancestry` is omitted on human-only themes, and `background` (including custom user text) never leaks into `knownCues` or `candidates`.

## 2. Technical Plan (How & Where)

- `packages/generator-engine/src/public-npc-constants.ts`:
  - `HUMAN_ONLY_NPC_THEMES`, `isHumanOnlyNpcTheme(theme?: string)`.
  - `npcConfig.backgrounds` (13 role-disjoint D&D 2024 core backgrounds) and `npcThemeConfig.backgrounds` for all 14 themes.
  - Set `npcThemeConfig.ancestries` for the 4 human-only themes to `["Human"]`.
  - Clean leaked background/job entries out of `npcThemeConfig.ancestries` on mixed themes (`Sci-Fi / Space Opera`, `Optimistic Exploration Sci-Fi`, `Post-Apocalyptic`, `Steampunk`, `Lancer`, `Space Opera Resistance`, `Space Western`).
  - Exact curated tables:
    - Multi-species `ancestries`:
      - `"Classic Fantasy"`: unchanged (12 D&D 2024 species + Half-Orc, Half-Elf).
      - `"Vampire / Gothic Noir"`: `["Human", "Dhampir", "Revenant", "Changed Mortal", "Witchblood"]`.
      - `"Cyberpunk / Corporate"`: `["Human", "Street-Modified Human", "Corporate Clone", "Synthetic Android", "Uplifted Organism"]`.
      - `"Sci-Fi / Space Opera"`: `["Human", "Android", "Alien", "Cyborg", "Gene-Modded Human"]`.
      - `"Optimistic Exploration Sci-Fi"`: `["Human (United Earth)", "Logic-bound alien", "Amorphous energy being", "Symbiotic species", "Cybernetic collective escapee", "Avian alien", "Amphibious alien"]`.
      - `"Post-Apocalyptic"`: `["Human", "Mutant", "Irradiated Human", "Pre-War Synth", "Gene-Altered"]`.
      - `"Steampunk"`: `["Human", "Clockwork Augmented", "Aetheric Sensitive", "Engineered Homunculus", "Steam-Forged Automaton"]`.
      - `"Lancer"`: `["Human", "Khalida", "Karrakin", "Cosmopolitan", "Flash-Clone", "Gene-Modded"]`.
      - `"Space Opera Resistance"`: `["Human", "Humanoid Alien", "Reptilian Alien", "Liberated Android", "Cyborg"]`.
      - `"Space Western"`: `["Human", "Scrap-Cyborg", "Gene-Tailored Spacer", "Alien Outworlder", "Synthetic"]`.
    - `backgrounds`:
      - `npcConfig.backgrounds` & `"Classic Fantasy"`: `["Acolyte", "Artisan", "Charlatan", "Criminal", "Entertainer", "Farmer", "Guide", "Hermit", "Sage", "Sailor", "Scribe", "Soldier", "Wayfarer"]`.
      - `"Pirate"`: `["Pressed Sailor", "Port Orphan", "Disgraced Naval Officer", "Island Fisher", "Dockside Labourer", "Shipwreck Survivor", "Cartographer's Apprentice", "Runaway Indentured"]`.
      - `"Cyberpunk / Corporate"`: `["Arcology Dropout", "Nomad Convoy Kid", "Lab Test Subject", "Disgraced Auditor", "Underground Courier", "Factory Line Worker", "Ex-Corp Security", "Data-Slum Scavenger"]`.
      - `"Vampire / Gothic Noir"`: `["Cemetery Sexton", "Disowned Aristocrat", "Street Urchin", "War Widow", "Cathedral Choir", "Apothecary's Assistant", "Debt-Prison Survivor", "Travelling Player"]`.
      - `"Cosmic Horror"`: `["Lighthouse Keeper", "Polar Expeditioner", "Asylum Orderly", "Coastguard Veteran", "Rare-Book Restorer", "Whaling Crew", "Telegraph Clerk", "Mining Surveyor"]`.
      - `"Sci-Fi / Space Opera"`: `["Colony-Born", "Void-Station Hauler", "Academy Washout", "Terraforming Crew", "Refugee Convoy Survivor", "Orbital Dockworker", "Mining Belt Prospector", "Corporate Archivist"]`.
      - `"Modern Conspiracy"`: `["Whistleblower", "Off-Grid Prepper", "Signal Analyst", "Former Diplomat", "Paramedic", "Forensic Accountant", "Decommissioned Soldier", "Academic Archivist"]`.
      - `"Post-Apocalyptic"`: `["Vault Dweller", "Wasteland Nomad", "Pre-War Cryo Survivor", "Caravan Guard", "Water-Farm Hand", "Bunker Archivist", "Slag-Heap Miner", "Ex-Raider"]`.
      - `"Western / Frontier"`: `["Frontier Pioneer", "Civil War Deserter", "Ranch Hand", "Stagecoach Driver", "Telegraph Operator", "Circuit Preacher", "Riverboat Gambler", "Surveyor's Aid"]`.
      - `"Steampunk"`: `["Colonial Expatriate", "Coal-Pit Stoker", "Disgraced Aristocrat", "Orphanage Apprentice", "Railway Navvy", "Patent-Office Clerk", "Canal Bargee", "Street Broadsheet Hawker"]`.
      - `"Lancer"`: `["Long-Rim Born", "Baronic Adherent", "Ungrateful", "Cosmopolitan Spacer", "Cradle Refugee", "Mining-Rig Hand", "Discharged Trooper", "Archive Clerk"]`.
      - `"Space Opera Resistance"`: `["Imperial Defector", "Moisture Farmer", "Frontier Native", "Shipyard Labourer", "Displaced Noble", "Cantina Musician", "Academy Cadet", "Scrap-Yard Salvager"]`.
      - `"Optimistic Exploration Sci-Fi"`: `["Colony Botanist", "Academy Graduate", "Orbital Cartographer", "Exchange Scholar", "Deep-Space Miner", "Merchant Freighter Crew", "Terraforming Engineer", "Cultural Liaison"]`.
      - `"Space Western"`: `["Asteroid Belter", "Displaced Colonist", "Desert Moon Native", "Terraformer Crew", "Core-World Runaway", "Freighter Steward", "Salvage Rig Hand", "Preacher's Ward"]`.
- `packages/generator-engine/src/public-npc-traits.ts`: update `NPC_ANCESTRY_TRAITS`, add `NPC_BACKGROUND_TRAITS` (closed `NPC_TRAIT_VOCABULARY`, no `feral`/`fanatical` on backgrounds, neutral entries per theme so 0 relaxations).
- `packages/generator-engine/src/public-npc-schema.ts`: add `background` axis immediately after `ancestry`.
- `packages/generator-engine/src/public-npc.ts` (`< 500` lines), `public-npc-table-card.ts`, `public-npc-dossier.ts`: add `background?: string`, `isHumanOnly: boolean`, omit Ancestry on human-only themes, include Background on all themes.
- `packages/generator-engine/src/campaign-generator-local-constants.ts`, `campaign-generator-theme.ts`, `campaign-generator-registry.ts`, `index.ts`: add `npcBackgroundsForTheme`, `NPC_BACKGROUNDS`, `isHumanOnlyNpcThemeId`, remove `race: "Human"` from `modern` and `cosmic_horror` defaults, wire `background` option and human-only `race` omission.
- `apps/web/src/lib/services/seo/generator-config.ts`, `random-idea.ts`, `apps/web/src/lib/components/generators/generator-option-rules.ts`, `GeneratorOptions.svelte`, `GeneratorConfigForm.svelte`, `apps/web/src/lib/components/seo/RPGNPCFormFields.svelte`, `NPCFormFields.svelte`, `GeneratorCoreFormFields.svelte`, `generator-page-character-defaults.ts`, `generator-page-generation.ts`, `generator-page-local-generation.ts`, `generator-artwork-subjects.ts`, `generator-page-drafts.ts`, `generator-page-guides.ts`, `generator-page-meta.ts`.
