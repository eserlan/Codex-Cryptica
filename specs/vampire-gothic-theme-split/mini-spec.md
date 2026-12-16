# Mini-Spec: Split "Vampire / Gothic Noir" into Gothic Horror and Vampire / Urban Noir (Option B)

## 1. Specification

### Goal & Problem Statement

Codex Cryptica currently merges two incompatible tabletop settings under a single theme/genre label, `"Vampire / Gothic Noir"` (backed by world theme ID `horror` / `horror_light` and `/generators/vampire`):

- **19th-century Victorian / Ravenloft Gothic Horror** — `Cemetery Sexton`, `Cathedral Choir`, `Corrupt Noble`, `Parish`/`Asylum Keeper`, silvered relics, carriage roads, and horse-drawn village folklore (`artworkGenre = "horror"`, portrait bucket `"historical"`).
- **Modern Urban Kindred / Masquerade Noir** — nightclubs, blood banks, Elysium penthouses, Second Inquisition surveillance, burnt burner phones, Kindred boons, and street predators.

Merging these causes immediate friction across generators, UI jargon, and AI artwork validation:

1. Existing generators pull Victorian sextons into _Vampire: The Masquerade_ prompts and inject modern Private Detectives, `Book of Nod` / `Elysium Records` jargon, and Goth Clubs into Ravenloft/Victorian gothic vaults.
2. Portrait generation maps `horror` to the `"historical"` style bucket (`TECH_GENRES` excludes `horror`), causing `HISTORICAL_TECH_GEAR_RE` to reject modern urban attire and props (`sunglasses`, `smartphone`, `hoodie`, `earpiece`, `kevlar`) while `seedArtwork` has `0` NPC portraits for `"horror"` (vs `20` for `"contemporary"`).
3. Pockets of the codebase have already begun splitting (`adventure/genres/gothic-horror.ts` vs `vampire.ts`, `loading-messages.ts`, `/for/gothic-horror` vs `/for/vampire-the-masquerade`), leaving theme identity fragmented.

Option B splits `"Vampire / Gothic Noir"` cleanly into two distinct genres and world themes while preserving full backward compatibility for saved vaults, URL slugs, SEO links, and legacy callers.

### Target Genres & World Themes

| Axis                                               | Gothic Horror                                                      | Vampire / Urban Noir                                                              |
| -------------------------------------------------- | ------------------------------------------------------------------ | --------------------------------------------------------------------------------- |
| **Generator Genre Label** (`factionConfig.themes`) | `"Gothic Horror"`                                                  | `"Vampire / Urban Noir"`                                                          |
| **World Theme IDs** (`THEMES` / `[data-theme]`)    | `horror` (dark) / `horror_light` (light)                           | `vampire` (dark) / `vampire_light` (light)                                        |
| **Display Names** (`THEMES[id].name`)              | `"Blood & Noir"` (`horror`), `"Archival Dossier"` (`horror_light`) | `"Crimson Velvet"` (`vampire`) / `"Nocturne Dossier"` (`vampire_light`)           |
| **Artwork Genre** (`ARTWORK_GENRES`)               | `"horror"` (portrait bucket: `"historical"`)                       | `"urban-noir"` (portrait bucket: `"tech"`, fallback `["contemporary", "horror"]`) |
| **Silhouette Genre** (`SilhouetteGenreSchema`)     | `"gothic"`                                                         | `"modern"` (with `"gothic"` fallback sharing in scorer)                           |
| **Public Hub Route** (`/generators/[theme]`)       | `/generators/gothic-horror`                                        | `/generators/vampire` (`localStorageId: "vampire"`)                               |
| **Default `/for` Links**                           | `/for/gothic-horror`                                               | `/for/vampire-the-masquerade`                                                     |

### User-Visible Behaviour

1. **Generator Theme Selectors**: Every public generator theme selector backed by `factionConfig.themes` offers `"Gothic Horror"` and `"Vampire / Urban Noir"` as separate options and removes `"Vampire / Gothic Noir"` from visible dropdown choices.
2. **NPC Generation**:
   - **Gothic Horror** retains the 19th-century gothic ancestries (`Human`, `Dhampir`, `Revenant`, `Changed Mortal`, `Witchblood`), all 8 existing 19th-century backgrounds (`Cemetery Sexton`, `Disowned Aristocrat`, `Street Urchin`, `War Widow`, `Cathedral Choir`, `Apothecary's Assistant`, `Debt-Prison Survivor`, `Travelling Player`), classic gothic roles (e.g. `Vampire Hunter`, `Occultist`, `Corrupt Noble`, `Fallen Clergy`, `Asylum Keeper`, `Estate Solicitor`, `Parish Inquisitor`), estates/chapel motives/secrets/factions, and Victorian/Ravenloft voice.
   - **Vampire / Urban Noir** provides modern nocturnal/Kindred ancestries (`Human`, `Vampire`, `Ghoul`, `Thin-Blood`, `Dhampir`), 8 modern urban backgrounds (e.g. `Nightclub Promoter`, `Blood-Bank Courier`, `Precinct Informant`, `Morgue Attendant`, `Disgraced Trust-Fund Heir`, `Graveyard-Shift Dispatcher`, `Tabloid Paparazzo`, `Street Cult Survivor`), urban noir roles (`Private Detective`, `Criminal Enforcer`, `Occultist`, `Vampire Hunter`, `Elysium Harpy`, `Prince's Fixer`, `Second Inquisition Agent`), modern Masquerade motives/secrets/factions, and street-noir / Kindred court voice.
3. **World Theme Picker & In-App Vaults**:
   - Campaign setup and settings (`THEMES` / `WorldThemePicker.svelte`) present **Gothic Horror** (`horror` / `horror_light`, Victorian parish/curse terminology) alongside **Vampire / Urban Noir** (`vampire` / `vampire_light`, inheriting VTM-adjacent terminology like `Book of Nod`, `Blood Bonds`, `Elysium Records`, `Humanity`, `Embrace`, `Torpor`).
   - Campaign quick-start, Oracle, Help loading messages, Starter Constellation, Entity Templates, Delve terminology (`"Lair"`), and Adventure Runtime (`worldStyleForTheme`) honour both `horror` and `vampire` without bleed.
4. **Artwork & NPC Portraits**:
   - Gothic Horror NPC portraits enforce the `"historical"` bucket (forbidding smartphones, hoodies, sunglasses, neon) and draw tenebrist Victorian gothic atmosphere.
   - Vampire / Urban Noir NPC portraits enforce the `"tech"` bucket via `"contemporary"` (allowing modern trench coats, sunglasses, earpieces, smartphones, neon streetlights while forbidding medieval chainmail/doublets/scrolls), and both genres receive non-cliché vampiric visual guidance in `npc-portrait-prompt.ts` that preserves requested complexions.
5. **Backward Compatibility**:
   - Existing callers, URL params, localStorage/vault IDs (`"horror"`), saved sessions, and tests passing `"Vampire / Gothic Noir"`, `"gothic"`, `"gothic-horror"`, `"vampire"`, or `"horror"` continue to resolve deterministically without silent fallback to Fantasy.

### Edge Cases & Constraints

- **No silent Fantasy fallback**: `dungeon-genre-coverage.test.ts` asserts every entry in `factionConfig.themes` exists in `DUNGEON_GENRE_TABLES` with minimum pool counts (`5–10` per field, `0` banned names). Both new labels must have dedicated tables before `factionConfig.themes` is updated.
- **Open cue normalisation invariant**: `public-npc-constants.test.ts` asserts every ancestry, background, and role option across `npcThemeConfig` normalises to a single valid kebab-case cue via `sanitizePublicGeneratorCues`. Avoid parenthetical qualifiers that strip meaningful words (e.g., use `"Vampire"`, `"Thin-Blood"`, `"Ghoul"` rather than `"Kindred (Vampire)"`, which strips to `"kindred"`).
- **Trait parity for `smart` NPC / Faction generation**: Every ancestry, background, role, and morality ID in `public-npc-constants.ts` must have matching trait entries in `public-npc-traits.ts`; every new faction type/scope/goal must have entries in `public-faction-traits.ts`.
- **`one-shot-seeds.ts` precedence bug**: Currently `if (/(dark fantasy|grimdark|vampire)/.test(g)) return "darkfantasy"` intercepts `"Vampire"` before the `"horror"` branch. Ordering must match `"gothic horror"` -> `"horror"` and `"vampire / urban noir"` intentionally without falling into `"darkfantasy"`.
- **Contrast & Palette Gates**: Any new `THEMES.vampire` and `VAMPIRE_LIGHT` definitions must pass `StylingTemplateSchema`, `scripts/check-ui-patterns.test.ts` (`>= 4.5:1` AA text contrast), and `packages/schema/src/entity-palette.test.ts` (distinct entity type tones).
- **Discovery Intent Governance (Constitution XIII)**: `apps/web/src/lib/content/discovery/governed-routes.ts` derives governed paths from `HUB_THEME_SLUGS`. Adding `/generators/gothic-horror` requires registering `hub-gothic-horror` in `apps/web/src/lib/content/discovery/entries/generators.ts` **before** adding the route slug, keeping `bun scripts/discovery-audit.mjs` clean.
- **`vampire-clan` generator identity**: Preserve `/generators/vampire-clan`, `/tools/vampire-clan-generator`, and existing R2 assets/drafts intact, updating its active hub/theme association to `"Vampire / Urban Noir"`.

### Success Criteria

- `"Gothic Horror"` and `"Vampire / Urban Noir"` are distinct, first-class themes across `schema`, `adventure-artwork-engine`, `generator-engine`, and `apps/web`.
- Generating an NPC, Faction, Dungeon, Adventure, Quest, Encounter, Heist, Tome, or Magic Item under `"Gothic Horror"` produces zero modern VTM anachronisms (no `Elysium`, `Masquerade`, `blood bank`, `burner phone`, `Private Detective`), and `"Vampire / Urban Noir"` produces zero 19th-century sextons/parish choirs.
- Legacy `"Vampire / Gothic Noir"` alias resolves cleanly in all resolvers; existing `worldThemeId = "horror"` vaults keep valid styling, templates, and artwork.
- Impacted validation passes with zero errors (`lint:changed`, `test:changed`, `svelte-check`, `fallow:audit`, `discovery-audit.mjs`).

---

## 2. Technical Plan

### Architectural Design & Canonical Mapping

```text
Legacy Input: "Vampire / Gothic Noir" (alias only, hidden from dropdowns)
   │
   ├──▶ "Gothic Horror" (WorldThemeId: "horror" / "horror_light")
   │      ├── Artwork genre: "horror" ("historical" portrait bucket)
   │      ├── Silhouette genre: "gothic"
   │      ├── Art-direction theme: ART_THEMES.horror (baroque tenebrism, silver, bone)
   │      ├── Public Hub: /generators/gothic-horror  ──▶ /for/gothic-horror
   │      └── Generators: 19th-c. estates, parishes, catacombs, antiquarian folklore
   │
   └──▶ "Vampire / Urban Noir" (WorldThemeId: "vampire" / "vampire_light")
          ├── Artwork genre: "urban-noir" ("tech" portrait bucket; fallback ["contemporary", "horror"])
          ├── Silhouette genre: "modern" (shares "gothic" and "modern" silhouettes)
          ├── Art-direction theme: ART_THEMES.vampire (rain-slicked asphalt, sodium/neon, crimson velvet)
          ├── Public Hub: /generators/vampire  ──▶ /for/vampire-the-masquerade + /generators/vampire-clan
          └── Generators: modern Kindred, Elysium penthouses, blood banks, Second Inquisition noir
```

### Backward-Compatibility & Alias Policy

- **UI / Config removal**: Remove `"Vampire / Gothic Noir"` from `factionConfig.themes` so public forms and random-idea selectors expose `"Gothic Horror"` and `"Vampire / Urban Noir"`.
- **Legacy Genre Aliasing**: Keep `"vampire / gothic noir"` in every genre alias/resolver map (`resolveAdventureGenreKey`, `dungeon/genres/index.ts`, `forGenre`, `artworkGenreForLabel`, `resolveHubGeneratorGenre`, `generator-theme-maps.ts`, `one-shot-seeds.ts`, `business-tables.ts`), defaulting `"Vampire / Gothic Noir"` to **`"Gothic Horror"`** (see _Open Decision #3_), while explicit `"vampire"` / `"urban noir"` aliases route to `"Vampire / Urban Noir"` and `"gothic"` / `"gothic noir"` / `"gothic horror"` route to `"Gothic Horror"`.
- **Stored Vault Theme ID `"horror"`**: Keep `id: "horror"` and `id: "horror_light"` as the canonical `WorldThemeId` for Gothic Horror so existing campaigns, `HORROR_LIGHT` tests (`theme.test.ts`, `apps/web/src/lib/stores/theme.test.ts`), and `/for/gothic-horror` remain valid with zero IndexedDB/OPFS migration. Update `/for/vampire-the-masquerade` to `theme: "vampire"`. Existing VTM users currently using `horror` can switch cleanly to `vampire` in Campaign Settings without losing vault data (`THEME_TEMPLATE_MAP.vampire` provides templates; `LAIR_THEME_IDS` includes `"vampire"`).

### Subsystem Changes

#### A. Schema & Portrait Prompt / Validation (`packages/schema/`)

- **`src/theme-templates.ts`**:
  - Refine `THEMES.horror` copy/jargon to reflect classic Gothic Horror (replace VTM-specific `"Book of Nod"`, `"Gehenna Signs"`, `"Elysium Records"`, `"Blood Bonds"`, `"Coterie"` with gothic archive/curse/lineage terms; retain contrast-verified hex palette & `HORROR_LIGHT` `"Archival Dossier"` invariants).
  - Add `THEMES.vampire` (`id: "vampire"`) and `VAMPIRE_LIGHT` (`id: "vampire_light"`) carrying modern urban noir visual styling (`0px` or sleek `2px` dark-slate/charcoal/deep-crimson tokens) and Kindred/Masquerade jargon (`Book of Nod`, `Elysium Records`, `Blood Bonds`, `Embrace`, `Torpor`).
- **`src/art-direction-catalogue.ts`**:
  - Retain `ART_THEMES.horror` (`aliases: ["gothic-horror", "gothic_horror"]`) and `FACTION_BLUEPRINTS.horror` for tenebrist gothic horror.
  - Add `ART_THEMES.vampire` (`id: "theme.vampire"`, `label: "Vampire / Urban Noir"`, `aliases: ["vampire-noir", "urban-noir", "vampire_noir", "vampire-urban-noir"]`, wet nocturnal street noir + high-contrast amber/neon/crimson lighting) and `FACTION_BLUEPRINTS.vampire`.
- **`src/npc-portrait-identity-types.ts`, `npc-portrait-identity-patterns.ts`, `npc-portrait-prompt.ts`**:
  - Add vampiric/undead ancestry visual guidance in `npc-portrait-prompt.ts` (line ~303): subtle unnatural stillness, piercing or subtly crimson/amber eyes, faint canines if mouth is parted, refined nocturnal wardrobe grounded in their `genre` (`historical` gothic vs `tech` contemporary) — explicitly instructing the model **not** to override requested dark/warm skin complexions into chalk-white, and avoiding campy bat/cape clichés unless specified.
  - Evaluate registering `"vampire"`, `"dhampir"`, `"revenant"`, `"ghoul"`, `"thin-blood"` in `PORTRAIT_ANCESTRY_TOKENS` vs keeping role/cue validation (`hasRequiredCueInPrompt` in `npc-portrait-identity-prompt-source.ts` already enforces presence of non-listed cues, so adding to `PORTRAIT_ANCESTRY_TOKENS` should only happen if explicit conflict checks are also added to `ANCESTRY_CONFLICTS`; keeping them as required cues while adding visual prompt guidance works safely with existing validation).
- **`src/silhouettes/` & `packages/adventure-artwork-engine/src/entity-classification.ts`**:
  - `entity-classification.ts`: Update `WORLD_STYLE_MATCHERS` so `["modern", ["modern", "vampire", "urban", "noir"]]` precedes or separates from `["gothic", ["gothic", "horror", "victorian"]]`, ensuring `"vampire"` / `"Vampire / Urban Noir"` entities resolve to `"modern"` silhouettes while `"horror"` / `"Gothic Horror"` resolves to `"gothic"`. Verify whether `modern` silhouette coverage (`currently 1 character, 0 location/faction/item/creature`) warrants borrowing `"gothic"` occult/night silhouettes or expanding the modern catalogue later (_Open Decision #4_).

#### B. Adventure Artwork Engine (`packages/adventure-artwork-engine/`)

- **`src/genres.ts`**:
  - Under **Open Decision #2 (Recommended 2A)**: map `THEME_ARTWORK_GENRE.horror = "horror"`, `THEME_ARTWORK_GENRE.vampire = "contemporary"`; update `GENRE_LABELS` with `"gothic horror": "horror"`, `"vampire / urban noir": "contemporary"`, `"urban noir": "contemporary"`, and legacy `"vampire / gothic noir": "horror"` (per compatibility rule). Note `seedArtwork` (`seed.ts`) already has `27` `"contemporary"` assets (`20` NPCs, `5` locations, `2` atmospheres) so `AWAITING_ART_GENRES` contract tests stay green immediately.
  - (Alternative 2B: introduce `"urban-noir"` to `ARTWORK_GENRES`, `TECH_GENRES`, `AWAITING_ART_GENRES`, and `GENRE_FALLBACKS` pointing to `["contemporary", "horror"]` until bespoke assets are generated).
- **`src/entity-classification.ts`**: Update `WORLD_STYLE_MATCHERS` as noted above.

#### C. Generator Engine (`packages/generator-engine/src/`)

1. **Core Theme Registries**:
   - `theme-id-labels.ts`: `horror` / `horror_light` -> `"Gothic Horror"`; `vampire` / `vampire_light` -> `"Vampire / Urban Noir"`.
   - `concept-pool.ts`: `GENRE_FAMILY` maps `"Gothic Horror": "gothic"`, `"Vampire / Urban Noir": "modern"` (or `"gothic"`), `"Vampire / Gothic Noir": "gothic"`.
   - `campaign-generator-theme.ts`: keep `horror` gothic defaults (`role: "Occultist"`, `faction: "Cult of the Damned"`, `dungeon: "Tomb & Catacomb"`); add `vampire` defaults (`role: "Private Detective"` or `"Elysium Harpy"`, `faction: "Vampire Court"`, `dungeon: "Black Site"`).
   - `campaign-generator-local-constants.ts`: `SETTLEMENT_GENRE_ALIASES` maps `"Gothic Horror": "Horror"`, `"Vampire / Urban Noir": "Vampire"` (or `"Modern"`), `"Vampire / Gothic Noir": "Horror"`.
   - `loading-messages.ts` & `starter-constellation.ts`: keep `horror` -> `"Gothic Horror"` (already present!), wire `vampire` / `vampire_light` to existing `"Vampire"` loading messages and add a Kindred/Elysium `vampire` entry to `starter-constellation.ts`.
2. **NPC Generator (`public-npc-constants.ts`, `public-npc-traits.ts`, `public-npc.ts`)**:
   - Replace `"Vampire / Gothic Noir"` in `npcThemeConfig` (`ancestries`, `backgrounds`, `roles`, `moralities`, `motivesByTheme`, `secretsByTheme`, `factionsByTheme`) and `NPC_THEME_VOICE` with separate `"Gothic Horror"` and `"Vampire / Urban Noir"` entries; add legacy alias resolution in `resolveNpc` (`public-npc.ts`) so `"Vampire / Gothic Noir"` -> `"Gothic Horror"`.
   - Update `public-npc-traits.ts` with `NPC_ANCESTRY_TRAITS`, `NPC_BACKGROUND_TRAITS`, `NPC_ROLE_TRAITS`, `NPC_ALIGNMENT_TRAITS` (plus optional `NPC_MOTIVE_TRAITS` / `NPC_SECRET_TRAITS`) for every new Urban Noir and revised Gothic Horror option.
3. **Faction & Vampire Clan (`public-faction-constants.ts`, `public-faction-traits.ts`, `public-faction-presets.ts`)**:
   - Update `factionConfig.themes` to replace `"Vampire / Gothic Noir"` with `"Gothic Horror"` and `"Vampire / Urban Noir"`.
   - Split `typesByTheme`, `scopesByTheme`, `goalsByTheme`, `FACTION_VIBE_GROUP` (add `"urban-noir"` or keep `"occult"`), and `FACTION_THEME_VOICE`; annotate all new keys in `public-faction-traits.ts` and presets in `public-faction-presets.ts`.
   - Keep `vampireConfig` focused on vampire clans/courts/broods (usable for both urban Masquerade and classic bloodlines; default hub theme `"Vampire / Urban Noir"`).
4. **Dungeons & Adventures (`dungeon/genres/`, `adventure/genres/`)**:
   - `adventure/genres/index.ts` & `public-adventure-constants.ts`: already have `gothicHorrorAdventureTables` (`gothic-horror.ts`) and `vampireAdventureTables` (`vampire.ts`); wire `"Gothic Horror": gothicHorrorAdventureTables`, `"Vampire / Urban Noir": vampireAdventureTables`, and legacy `"Vampire / Gothic Noir": gothicHorrorAdventureTables`; polish any stray 19th-c. anachronisms in `vampire.ts` (`1887` -> `a century-old clipping`); update `ADVENTURE_GENRE_ALIASES` (`vampire` / `urban noir` -> `"Vampire / Urban Noir"`, `gothic noir` / `gothic horror` -> `"Gothic Horror"`).
   - `dungeon/genres/index.ts`: rename/point `vampireTables` (`dungeon/genres/vampire.ts`, which is 100% classic gothic) to `"Gothic Horror"`, create `dungeon/genres/vampire-urban-noir.ts` (modern underground blood-vaults, blacked-out VIP nightclubs, condemned subway annexes, Second Inquisition black-sites, meatpacking cold-stores — meeting all `dungeon-genre-coverage.test.ts` minimums), and map `"Vampire / Gothic Noir"` as an alias so legacy callers resolve cleanly.
5. **Remaining Per-Theme Generators**:
   - **Clone & Specialise** (replace `"Vampire / Gothic Noir"` with dedicated `"Gothic Horror"` + `"Vampire / Urban Noir"` pools, keeping `"Vampire / Gothic Noir"` alias fallback):
     - `public-quest.ts` (`THEME_TO_QUEST_GENRE`, `tonesByTheme`, `scalesByTheme`, `locationsByTheme`, `antagonistsByTheme`, `hooksByTheme`)
     - `public-encounter.ts`, `public-heist.ts`
     - `public-tome-constants.ts` & `public-tome.ts` (including modern urban era handling in `resolveTomeEra`)
     - `public-magic-item.ts`, `public-minor-magic-item.ts`, `public-artifact.ts` (including `"occult"` causality list updates)
     - `public-names-constants.ts`, `public-language.ts`, `public-pantheon-constants.ts`, `public-creature-constants.ts`, `public-council-vote-constants.ts`
   - **Settlement / Social Hub / News / Nation (`public-settlement-constants.ts`, `public-social-hub-config.ts`, `public-news-sheet.ts`, `public-nation.ts`)**:
     - `"Horror"` in settlement/nation/news-sheet is rural/gothic (`Isolated village`, `Lantern`/`Knell`), whereas `"Horror"` in `public-social-hub-config.ts` is modern (`Goth Club`, `Blood Bar`, `Speakeasy`). Split cleanly by adding a `"Vampire"` (or `"Urban Noir"`) key alongside `"Horror"` (with `"Goth Club"` / `"Blood Bar"` moved to `"Vampire"`, and `"Mourning Parlour"` / `"Village Tavern"` / `"Apothecary Parlor"` added to `"Horror"`).
   - **Coarse Genre Matchers (`one-shot-seeds.ts`, `business-tables.ts`, `point-crawl-tables.ts`, `public-magic-system-constants.ts`)**:
     - Fix `one-shot-seeds.ts` ordering so `"gothic horror"` -> `"horror"` and `"vampire / urban noir"` -> `"modern"` or `"horror"` (never matching `"darkfantasy"` on `"vampire"`).
     - Ensure `business-tables.ts` maps `"gothic horror"` -> `"horror"` and `"vampire / urban noir"` -> `"modern"` (or `"horror"`, note `/urban/` already matches `"modern"`).

#### D. Web App, Hubs, SEO & Discovery (`apps/web/`)

- **CSS & Theme Runtime**:
  - `apps/web/src/app.css` & `app.html`: add `[data-theme="vampire"]` and `[data-theme="vampire_light"]` CSS variable blocks and inline FOUC theme bootstrap entries.
  - `apps/web/src/lib/theme/theme-dom.ts`: register `vampire` / `vampire_light` theme-pair resolution.
  - `apps/web/src/lib/services/adventure/world-style.ts`: map `horror` -> `"Gothic Horror"`, `vampire` -> `"Vampire / Urban Noir"`.
  - `apps/web/src/lib/services/EntityTemplateService.svelte.ts` & `EntityTemplateConstants.ts`: map `vampire` to `VAMPIRE_TEMPLATES` (or `HORROR_TEMPLATES` fallback) alongside `horror: HORROR_TEMPLATES`.
  - `apps/web/src/lib/utils/delve-terminology.ts`: add `"vampire"` to `LAIR_THEME_IDS`.
  - `apps/web/src/lib/components/settings/theme-mapper.ts`: map `"vampire"` -> `"horror"` (until a dedicated pack exists) alongside `"horror"`.
  - `apps/web/src/lib/services/demo.ts`: align `vampire` demo preset `theme: "vampire"` (or keep `"horror"` until a dedicated demo JSON differs).
- **SEO Generator Helpers & Form Plumbing**:
  - `apps/web/src/lib/components/seo/generator-theme-maps.ts`: add `"gothic-horror": "Gothic Horror"` and update `vampire` -> `"Vampire"` / `"Vampire / Urban Noir"`, updating `HUB_THEME_STORAGE_IDS` (`"gothic-horror": "horror"`, `vampire: "vampire"`), `mapShipGenreToTheme`, `mapOneShotGenreToTheme`, and `SOCIAL_HUB_GENRE_TO_THEME` with legacy `"Vampire / Gothic Noir"` support.
  - `apps/web/src/lib/components/seo/generator-page-identity.ts`: map `"Gothic Horror": "horror"`, `"Vampire / Urban Noir": "vampire"`, `"Vampire / Gothic Noir": "horror"`.
  - `apps/web/src/lib/components/seo/generator-page-hub-state.ts`: `resolveThemeFromHub` maps `gothic-horror` -> `"Gothic Horror"`, `vampire` -> `"Vampire / Urban Noir"`; `vampire-clan` returns `{ activeTheme: "Vampire / Urban Noir" }`.
  - `apps/web/src/lib/components/seo/GeneratorSwitcherMenu.svelte`: allow `/generators/vampire-clan` when `themeId === "horror" || themeId === "vampire"` (or exclusively `"vampire"` — keeping both avoids hiding it from horror users while foregrounding it on vampire).
  - `apps/web/src/lib/services/seo/random-idea.ts` & `generator-helpers.ts`: replace `"Vampire / Gothic Noir"` with `"Gothic Horror"` + `"Vampire / Urban Noir"` + alias fallback.
  - `apps/web/src/lib/components/seo/generator-page-guides.ts` & `generator-page-meta.ts`: update guide copy mentioning `"Vampire / Gothic Noir"` (L1557) and theme counts/links cleanly.
  - `apps/web/src/lib/components/seo/curated-artwork-specs.ts`: verify works via `isHumanOnlyNpcTheme` (neither Gothic Horror nor Vampire / Urban Noir is human-only).
- **Public Hubs, Content Packs & Discovery Governance**:
  - `apps/web/src/lib/content/hub-themes.ts` (`HUB_THEME_LABELS`) & `apps/web/src/routes/(marketing)/generators/[theme=theme_hub]/theme-config.ts`: update `vampire` hub (`localStorageId: "vampire"`, focused on Kindred/Masquerade urban noir) and add `"gothic-horror"` hub (`localStorageId: "horror"`, focused on estates, curses, gothic parishes, linking `/for/gothic-horror` & `/examples/lady-vivienne-morvath-gothic-horror-villain`).
  - `apps/web/src/routes/(marketing)/generators/[slug=generator_slug]/generator-theme.ts`: update `HUB_THEME_TO_GENERATOR_GENRE` with `"gothic-horror": "Gothic Horror"` and `vampire: "Vampire / Urban Noir"` (or `"Vampire"` matching settlement/quest maps).
  - `apps/web/src/lib/content/for/packs/gothic-horror.ts` (`theme: "horror"`, `hub: "gothic-horror"`) & `vampire-the-masquerade.ts` (`theme: "vampire"`, `hub: "vampire"`).
  - `apps/web/src/lib/content/discovery/entries/generators.ts` & `entries/for.ts`: register `hub-gothic-horror` **before** activating the route, tighten `hub-vampire` rationale/intent, and update `for-gothic-horror.relatedIntents`.

### Risks & Mitigations

- **Contrast / Entity-Palette CI failure on new `vampire` CSS theme**: Validate tokens early against `packages/schema/src/theme.test.ts`, `entity-palette.test.ts`, and `scripts/check-ui-patterns.test.ts`.
- **Silent fallback in `forGenre` / `DUNGEON_GENRE_TABLES` / `ADVENTURE_GENRE_TABLES`**: Add negative/alias tests and run `dungeon-genre-coverage.test.ts` right after adding tables.
- **Discovery Audit failure (`prebuild` / PR gate)**: Add `hub-gothic-horror` in `discovery/entries/generators.ts` prior to adding `"gothic-horror"` to `HUB_THEME_LABELS`, and run `bun scripts/discovery-audit.mjs`.
- **Portrait validation rejecting modern attire under `Vampire / Urban Noir` or overrides of requested dark skin**: Ensure `"Vampire / Urban Noir"` resolves to `"contemporary"` (in `TECH_GENRES`) and explicitly state in `npc-portrait-prompt.ts` that requested demographic complexions are preserved.

### Locked Product Decisions

1. **Display Names (`THEMES[id].name` & Generator Labels)**:
   - Generator genre labels: `"Gothic Horror"` and `"Vampire / Urban Noir"`.
   - World theme display names: keep `horror` dark `"Blood & Noir"` and `horror_light` `"Archival Dossier"`; add `vampire` (`"Crimson Velvet"`) and `vampire_light` (`"Nocturne Dossier"`).
2. **Artwork Genre (`Option 2B` — `"urban-noir"`)**:
   - Add `"urban-noir"` to `ARTWORK_GENRES`, `TECH_GENRES`, `AWAITING_ART_GENRES`, and `GENRE_FALLBACKS` (`"urban-noir": [{ genre: "contemporary" }, { genre: "horror" }]`).
   - Add moody urban gothic-noir art direction (`ART_THEMES.vampire` + `FACTION_BLUEPRINTS.vampire` with `"urban-noir"` alias support) in `packages/schema/src/art-direction-catalogue.ts`, plus `"Vampire"` / undead visual cues in `packages/schema/src/npc-portrait-prompt.ts` preserving explicit skin tones.
3. **Legacy Alias & `"Vampire"` Ancestry Scope**:
   - Legacy `"Vampire / Gothic Noir"` resolves to `"Gothic Horror"`; `"vampire"` resolves to `"Vampire / Urban Noir"`.
   - `"Vampire"` ancestry is included only in `"Vampire / Urban Noir"` (`"Human"`, `"Vampire"`, `"Ghoul"`, `"Thin-Blood"`, `"Dhampir"`); `"Gothic Horror"` keeps `"Human"`, `"Dhampir"`, `"Revenant"`, `"Changed Mortal"`, and `"Witchblood"`.
4. **Silhouettes (`"Vampire / Urban Noir"`)**:
   - `"Vampire / Urban Noir"` (`"modern"` `worldStyle`) shares `"gothic"` and `"modern"` silhouettes in `packages/adventure-artwork-engine/src/silhouettes.ts`.
5. **Public Hub Route Split (`/generators/gothic-horror` + `/generators/vampire`)**:
   - Add `/generators/gothic-horror` (pointing to `/for/gothic-horror`) alongside `/generators/vampire` (pointing to `/for/vampire-the-masquerade` and `/generators/vampire-clan`), pre-registering `hub-gothic-horror` in `apps/web/src/lib/content/discovery/entries/generators.ts`.

---

## 3. Tasks & Execution Sequence

### Phase 1: Confirm Decisions & Schema Foundation

- [x] Resolve Open Product Decisions #1–#5 (locked per above).
- [x] **Discovery Pre-Registration**: If splitting `/generators/gothic-horror`, add `hub-gothic-horror` and tighten `hub-vampire` and `for-gothic-horror` in `apps/web/src/lib/content/discovery/entries/generators.ts` & `entries/for.ts` before adding hub routes; verify with `bun scripts/discovery-audit.mjs`.
- [x] **World Themes & Art Direction (`packages/schema/`)**:
  - Update `THEMES.horror` copy/jargon and add `THEMES.vampire` + `VAMPIRE_LIGHT` in `packages/schema/src/theme-templates.ts`.
  - Add `ART_THEMES.vampire` and `FACTION_BLUEPRINTS.vampire` in `packages/schema/src/art-direction-catalogue.ts`.
  - Update `packages/schema/src/npc-portrait-prompt.ts` (and `npc-portrait-identity-types.ts` if adding `urban-noir` / ancestry tokens) with non-cliché vampiric visual guidance preserving requested complexions.
  - **Tests**: Update/add cases in `packages/schema/src/theme.test.ts`, `entity-palette.test.ts`, `npc-portrait-identity.test.ts`, and `art-direction-composer.test.ts` (covering valid token/contrast, `vampire` theme lookup, portrait modern gear acceptance vs historical rejection, and dark-skin non-override).

### Phase 2: Artwork & Classification (`packages/adventure-artwork-engine/`)

- [x] Update `THEME_ARTWORK_GENRE` and `GENRE_LABELS` in `packages/adventure-artwork-engine/src/genres.ts` for `"Gothic Horror"` (`"horror"`), `"Vampire / Urban Noir"` (`"contemporary"` or `"urban-noir"`), and `"Vampire / Gothic Noir"` alias.
- [x] Update `WORLD_STYLE_MATCHERS` in `packages/adventure-artwork-engine/src/entity-classification.ts` so `vampire` / `Vampire / Urban Noir` separates cleanly from `gothic` / `horror`.
- [x] **Tests**: Add positive + unknown/unmapped negative tests in `packages/adventure-artwork-engine/tests/genres.test.ts` and silhouette classification tests.

### Phase 3: Core Generator Engine Split (`packages/generator-engine/`)

- [x] **Registries & Adapters**: Update `theme-id-labels.ts`, `concept-pool.ts`, `campaign-generator-local-constants.ts`, `campaign-generator-theme.ts`, `loading-messages.ts`, and `starter-constellation.ts` with `vampire` / `vampire_light` and refined `horror` / `"Gothic Horror"`.
- [x] **NPC Split**: Split `npcThemeConfig` & `NPC_THEME_VOICE` in `public-npc-constants.ts`, add full `public-npc-traits.ts` annotations for every new/revised option, and add legacy alias fallback in `public-npc.ts`.
- [x] **Faction & Vampire Clan**: Split `factionConfig` (`themes`, `typesByTheme`, `scopesByTheme`, `goalsByTheme`, `FACTION_VIBE_GROUP`, `FACTION_THEME_VOICE`) in `public-faction-constants.ts`, update `public-faction-traits.ts` and `public-faction-presets.ts`.
- [x] **Dungeons & Adventures**: Wire `"Gothic Horror"` and `"Vampire / Urban Noir"` in `adventure/genres/index.ts` & `public-adventure-constants.ts`; map `dungeon/genres/vampire.ts` to `"Gothic Horror"`, author `dungeon/genres/vampire-urban-noir.ts`, and add both + alias to `dungeon/genres/index.ts`.
- [x] **Remaining Per-Theme Generators & Coarse Matchers**: Update `public-quest.ts`, `public-encounter.ts`, `public-heist.ts`, `public-tome-constants.ts`, `public-tome.ts`, `public-magic-item.ts`, `public-minor-magic-item.ts`, `public-artifact.ts`, `public-names-constants.ts`, `public-language.ts`, `public-pantheon-constants.ts`, `public-creature-constants.ts`, `public-council-vote-constants.ts`, `public-settlement-constants.ts`, `public-social-hub-config.ts`, `public-news-sheet.ts`, `public-nation.ts`, `one-shot-seeds.ts` (fix `"vampire"` vs `"darkfantasy"` ordering), and `business-tables.ts`.
- [x] **Tests**: Run & extend `dungeon-genre-coverage.test.ts`, `public-npc-constants.test.ts` (cue normalisation), `public-npc.test.ts` (Gothic vs Urban Noir distinct pools + `"Vampire / Gothic Noir"` alias fallback), `public-faction.test.ts`, `public-adventure.test.ts`, `public-tome.test.ts`, `campaign-generator-theme.test.ts`, `loading-messages.test.ts`, and `one-shot-variety.test.ts`.

### Phase 4: Web Theme System, SEO Pages & Hubs (`apps/web/`)

- [x] **Theme CSS & App Services**: Add `vampire` / `vampire_light` CSS tokens and bootstrap mappings in `apps/web/src/app.css`, `app.html`, `lib/theme/theme-dom.ts`; update `world-style.ts`, `EntityTemplateConstants.ts` / `EntityTemplateService.svelte.ts`, `delve-terminology.ts`, `theme-mapper.ts`, and `demo.ts`.
- [x] **SEO Generators & Helpers**: Update `generator-theme-maps.ts`, `generator-page-identity.ts`, `generator-page-hub-state.ts`, `GeneratorSwitcherMenu.svelte`, `random-idea.ts`, `generator-helpers.ts`, `generator-page-guides.ts`, and `generator-page-meta.ts`.
- [x] **Hubs & `/for` Packs**: Update `hub-themes.ts`, `routes/(marketing)/generators/[theme=theme_hub]/theme-config.ts`, `routes/(marketing)/generators/[slug=generator_slug]/generator-theme.ts`, and `apps/web/src/lib/content/for/packs/gothic-horror.ts` & `vampire-the-masquerade.ts`.
- [x] **Tests**: Update/add positive & negative/alias tests in `apps/web/src/lib/stores/theme.test.ts`, `world-style.test.ts`, `generator-theme-maps.test.ts`, `generator-page-hub-state.test.ts`, `generator-page-guides.test.ts`, `theme-config.test.ts`, `for/registry.test.ts`, `FactionFormFields.test.ts`, `DungeonFormFields.test.ts`, `builtin-templates.test.ts`, and `scripts/check-ui-patterns.test.ts`.

---

## 4. Verification Gate

Run **only** impacted checks scoped against the base branch (never repository-wide `bun run test` or `bun run lint`):

1. **Changed-file lint**:
   `bun run lint:changed`
2. **Type-check** (run inside affected workspaces reported by `bun scripts/affected-workspaces.mjs`):
   `cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error`
   (and workspace `tsc --noEmit` in modified packages if applicable)
3. **Impacted unit & integration tests**:
   `bun run test:changed`
   (Explicitly verify `dungeon-genre-coverage.test.ts`, `public-npc-constants.test.ts`, `genres.test.ts`, `theme.test.ts`, `entity-palette.test.ts`, `check-ui-patterns.test.ts`, `theme-config.test.ts`, `generator-theme-maps.test.ts`, and `generator-page-hub-state.test.ts` pass on both positive and negative/alias assertions.)
4. **Fallow audit**:
   `bun run fallow:audit`
5. **Discovery Intent audit** (mandatory for hub/SEO copy/route edits):
   `bun scripts/discovery-audit.mjs`
6. **Specialist code review**:
   Run `codex-review` against the final branch diff before opening a PR.
