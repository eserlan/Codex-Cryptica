# ESSER 1/5: System Profile, Rules Kernel and Sheet Templates Mini-Spec

Issue: #5838 (parent epic #5837). Canonical rules: https://esser.pages.dev/ (v2.0, April 2026).

## 1. Specification (What & Why)

### Problem Statement

Codex Cryptica can't run a vault on ESSER v2.0. There is no system profile to pick, no sheets that match ESSER's attributes, skills and strikes, and no pure rules code that the roll UI (#5839), generators (#5840) and AI GM (#5841) could share. This slice builds those foundations without adding any new controls to the sheet.

### Scope & Boundaries

- **In Scope**:
  - `esser` system profile (rules version `2.0`, provenance) in the default `GameSystemRegistry`. It shows up in Game System settings and persists like ToV does.
  - A pure, deterministic rules module for ESSER:
    - standard checks
    - opposed checks
    - strike apply, recover and reset
    - adversary tier table and validation
    - character build validation
  - Built-in templates: an ESSER Character and an ESSER NPC/Adversary sheet.
  - Default template pre-selection in the picker, driven by the profile's `characterTemplateId` / `npcTemplateId` / `creatureTemplateId`. This is generic code, so ToV gets it too.
  - Regression tests for system-neutral and ToV profiles, templates and template ordering.
- **Out of Scope**:
  - Click-to-roll, the strike control, Player View and VTT quick stats (#5839). Until then, strikes render as a plain counter.
  - Replacing the `isTovLuckField`/`isTovDoomField` branches in `StatSheetView` and `TokenQuickStats` with a field-to-control lookup. That is the first task of #5839.
  - Replacing the profile's `hasLuck`/`hasDoom` flags with a generic resource list. Dropped: only tests read those flags.
  - Generator mechanics (#5840), AI GM (#5841), stat-block import (stays ToV-only), help guide and interchange (#5842).
  - A new `checkbox` sheet field type.
  - Automatic milestone advancement.
  - The subsystem wording for Mental & Pressure, Chases and Social.

### Owner Decisions (settled 2026-12-11)

| Question                                                                               | Decision                                                                                                                                          |
| -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------- |
| Boss strike capacity: table says 3+, quick reference says 2–3+                         | **Minimum 3, default 3.** The GM may raise it. Values below 3 produce a warning. The site's quick reference should be corrected to 3+ separately. |
| Losing a check: core rule says "Risk 1 Strike", Mental & Pressure says "Lose → Strike" | **Always a risk.** The kernel returns `strikeRisk: true`, never an applied strike. The GM applies it.                                             |
| What counts as a rest                                                                  | **Not checked.** `recoverStrike` removes 1 whenever called. Resetting at the end of an adventure is a separate explicit action.                   |
| Traits that override core rules (e.g. "ties count as wins when defending")             | **Display only.** The kernel ignores traits; the GM rules on them, using the trait text shown with the result.                                    |
| Skills storage                                                                         | **One item-table, one row per trained skill.** Untrained skills are +0 and have no row.                                                           |
| New-entity template defaults                                                           | **Pre-select in the picker** for all systems that declare template ids.                                                                           |
| Starter build rules broken                                                             | **Warn, never block.** A `Build` field set to anything but `Starter` silences the starter warnings. Level > 1 checks only the caps.               |
| Field-to-control lookup clean-up                                                       | **Deferred to #5839.**                                                                                                                            |

### Acceptance Criteria

- [ ] `gameSystemRegistry.get("esser")` returns the ESSER profile with:
  - `version: "2.0"`
  - provenance pointing to `https://esser.pages.dev/`
  - template ids for the character, NPC and creature sheets
  - `supportedResources: ["strikes"]`
  - `hasLuck` and `hasDoom` both false
- [ ] Game System settings lists ESSER. Choosing it persists to the vault's `.codex/config.json` and IndexedDB cache, and survives a vault switch and reload. Switching back to System Neutral leaves existing entity sheets unchanged.
- [ ] `resolveStandardCheck` returns the band from the total:
  - Failure: 9 or less
  - Success with Cost: 10–14
  - Full Success: 15–19
  - Epic Success: 20 or more

  A roll outside 1–20, or a non-integer roll or bonus, returns an error result.

- [ ] `resolveOpposedCheck` takes the actor's roll plus bonus, and either the opponent's roll plus bonus or a manually entered total. It returns both totals, the signed margin, and an outcome:
  - Decisive: margin of 5 or more
  - Partial: margin of 1–4
  - Stalemate: margin of 0, with `strikeRisk: false`
  - Turned: negative margin, with `strikeRisk: true`

  It never changes strikes.

- [ ] Strike functions:
  - `applyStrike` stops at capacity and reports `out: true` once capacity is reached.
  - `recoverStrike` stops at 0.
  - `resetStrikes` returns 0.
  - Each returns `{ value, out, clamped, reason? }`, in the same shape as `adjustTovLuck`.
- [ ] `ESSER_ADVERSARY_TIERS` matches the table on the site. `validateAdversary` warns when the bonus is outside its tier's range, or when strikes don't match the tier (Boss: fewer than 3).

  | Tier   | Strikes   | Bonus    |
  | ------ | --------- | -------- |
  | Minion | 1         | +0 to +2 |
  | Tough  | 2         | +2 to +4 |
  | Elite  | 3         | +4 to +5 |
  | Boss   | 3 or more | +5 to +6 |

- [ ] `validateCharacterBuild` returns plain-language issues and never throws.
  - Always checked: level must be a whole number from 1 to 7; each attribute must be at most +3; skill tier must be 1, 2 or 3.
  - At level 1 with `Build = Starter`: attributes must be exactly +2/+1/0/0 in any order, with exactly 1 Master, 2 Expert and 3 Skilled.
  - When `Build` is anything other than Starter, it returns no starter issues.
- [ ] `builtin-esser-character` and `builtin-esser-npc` appear in the template picker. In an ESSER vault, a Character entity lists the ESSER Character sheet first, marked as the default, and NPC and Creature entities list the ESSER NPC/Adversary sheet first in the same way.
- [ ] The ESSER templates have no HP, AC, damage, initiative or spell-slot fields, and no gear bonus column.
- [ ] ToV templates and the system-neutral profile are unchanged. In a ToV vault, the picker marks the ToV defaults the same way. Template ordering is unchanged for profiles that declare no default.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/schema/src/game-system.ts`:
    - Add `ESSER_SYSTEM_ID = "esser"` and `ESSER_SYSTEM_PROFILE`, and register it by default.
    - Add a pure `defaultTemplateIdFor(profile, category)` helper. It maps character, npc and creature to the matching template id.
  - `packages/stat-sheet-engine/src/rules-sources/esser-manifest.ts` (new): pinned source, version `2.0`, release `2026-04`, retrieval date, and a licence string.
  - `packages/stat-sheet-engine/src/rules-sources/esser-rules.ts` (new):
    - check and opposed resolution, band constants
    - strike functions
    - `ESSER_RULES_REFERENCE`, a concise summary that #5841's AI context will reuse
  - `packages/stat-sheet-engine/src/rules-sources/esser-build.ts` (new): `ESSER_ADVERSARY_TIERS`, `validateAdversary`, `validateCharacterBuild`, and `readEsserCharacter(fields)`, a pure helper that pulls sheet fields into a typed shape.
  - `packages/stat-sheet-engine/src/rules-sources/esser-templates.ts` (new): the two templates and their ids.
  - `packages/stat-sheet-engine/src/rules-sources/index.ts`: export the new modules.
  - `packages/stat-sheet-engine/src/entity-sheet/template-discovery.ts`: `partitionTemplatesForCategory` takes an optional `defaultTemplateId` and puts that template first in `suggested`.
  - `apps/web/src/lib/stores/stat-sheet/built-in-templates.ts`: add the ESSER templates after the ToV templates.
  - `apps/web/src/lib/components/stats/StatSheetTemplateOptions.svelte` and `StatSheetTemplateModal.svelte`:
    - Pass the resolved profile's default id.
    - Show a small "Default for {system}" badge, using `text-theme-primary`, the `text-micro` uppercase label style, and `icon-[lucide--star] h-3 w-3`.
- **Data Contracts & State Flow**:
  - **Character template fields:**

    | Section    | Fields                                                                                                                                                              |
    | ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
    | Identity   | `concept`, `drive`, `edge`, `flaw` (text); `level` (number, 1–7; blank reads as 1); `build` (text; blank reads as Starter)                                          |
    | Attributes | `might`, `agility`, `mind`, `charm` (number, 0–3)                                                                                                                   |
    | Skills     | `skills` item-table with columns `skill` (text), `alias` (text, "Genre name"), `tier` (number, 1–3), `attribute` (text, "Usual attribute"); `linkVaultItems: false` |
    | Interface  | `interface_flavour` (text, optional)                                                                                                                                |
    | Strikes    | `strikes` counter (min 0, max 3, `startValue: 0`, "Strikes taken")                                                                                                  |
    | Gear       | `gear` item-table with columns `name` and `permission` ("What it lets you do")                                                                                      |
    | Notes      | `notes` (longtext)                                                                                                                                                  |

  - **NPC/Adversary template fields:** `concept`; `tier` (text, labelled Minion/Tough/Elite/Boss); `bonus` (number, one combined bonus, no min/max so homebrew isn't blocked, so it is never added to an attribute or skill); `strikes` counter (min 0, max 2, `startValue: 0`; the GM edits max for other tiers); `trait` (longtext).
  - Strikes count up from 0 to capacity, and the character is out at capacity. The kernel functions take `(current, capacity)` so they work for any tier.
  - Persistence uses the existing system profile storage (IndexedDB cache plus `.codex/config.json`) and the sheet's frontmatter. No migration.
- **UI & Design Tokens**: Only the picker badge (above). The badge is text plus an icon, so it doesn't rely on colour alone.

### Key Technical Decisions & Tradeoffs

- **Rules live in `stat-sheet-engine/rules-sources`, next to the ToV modules, not in a new package.** The rules module is small and framework-free, and #5839–#5841 already import from this package.
- **The kernel takes numbers, not sheets.** `resolveStandardCheck({ roll, bonus })`, where a character's bonus is attribute plus skill and an NPC's is its combined bonus. Callers choose which attribute and skill to use, so pairing stays free and an NPC's bonus is never counted twice.
- **"Risk" is a value, not an action.** On a lost check (`turned`), `strikeRisk: true` is the only output. On a `decisive` result, `mayInflictStrike: true` is returned. This contract is fixed for #5839 and #5841.
- **The homebrew marker is a `Build` text field, not a new checkbox field type.** This avoids a schema change. Blank or "Starter" (case-insensitive, after trimming) is a starter build; anything else counts as advanced or homebrew. Template fields cannot carry starting values (`StatSheetTemplateFieldSchema` omits `value`), so blank defaults are read rather than stored.
- **Template pre-selection is generic.** ToV gains the badge too. That is a small visible ToV change, accepted by the owner.
- **One adversary template for both NPCs and creatures.** ESSER uses one tier table for both. If the related-category ordering doesn't place it first for creatures, the profile's `creatureTemplateId` takes care of that.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: ESSER vault → create a Character → the picker suggests the ESSER Character sheet first → apply it → the sheet persists → reload → same values.
- **Negative / Error Path**:
  - Invalid roll (0, 21, 3.5, NaN) → `{ ok: false, reason }`, never a band.
  - `applyStrike` at capacity → `clamped: true` with a reason.
  - `recoverStrike` at 0 → `clamped: true`.
  - Malformed sheet → `readEsserCharacter` never throws. Blank attributes read as +0 silently (a fresh sheet); non-numeric attributes read as +0 and are reported; a skill row with a non-numeric tier is left out and reported.
  - Unknown system id → the existing fallback profile; ESSER is not involved.
- **Cancellation / Edge Case**:
  - Tie → stalemate, `strikeRisk: false`.
  - Margins of exactly +5, +4, +1, −1 sit on the band edges.
  - Totals of exactly 9, 10, 14, 15, 19 and 20 sit on the band edges.
  - Totals above 20 (e.g. roll 20 + 6) stay Epic Success.
  - Boss with 4 strikes → valid. Boss with 2 → warning.
  - Level 3 with two Masters → no starter warning.
  - Attribute +4 → warning at any level, unless the Build is homebrew.
  - Switching an existing vault from ToV to ESSER leaves ToV sheets untouched.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **Task 1: Tests (TDD)**
  - `esser-rules.test.ts`: every band edge, opposed margins, the manual opponent total, invalid inputs, strike bounds and reset.
  - `esser-build.test.ts`: tier table, Boss minimum, starter pass and fail, level > 1 relaxation, homebrew silencing, malformed sheet.
  - `game-system.test.ts`: ESSER registered, `defaultTemplateIdFor`, neutral and ToV unchanged.
  - `template-discovery` tests: default goes first; no default leaves ordering unchanged.
- [ ] **Task 2: Profile + manifest**: `ESSER_SYSTEM_PROFILE`, registration, `defaultTemplateIdFor`, `esser-manifest.ts`.
- [ ] **Task 3: Kernel**: `esser-rules.ts`, `esser-build.ts`, exports.
- [ ] **Task 4: Templates**: `esser-templates.ts`, added to `built-in-templates.ts`. Test that neither template has HP, AC, damage or initiative fields.
- [ ] **Task 5: Picker default**: add the `defaultTemplateId` parameter to `partitionTemplatesForCategory`, the badge in `StatSheetTemplateOptions`, and the wiring in `StatSheetTemplateModal`. Component test for an ESSER vault and for a ToV vault.
- [ ] **Task 6: Persistence regression**: `system-profile.svelte.test.ts` cases for an ESSER vault (save, reload, switch back to neutral) and `GameSystemSettings` listing ESSER.
- [ ] **Task 7: Verification gate** (below), then `codex-review`.

---

## 4. Verification Gate

```bash
bun scripts/lint-changed.mjs --base origin/staging
bun scripts/test-changed.mjs --base origin/staging
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bunx fallow audit --format json --quiet --explain --gate-marker agent
```

## 5. Open Owner Items (outside this slice)

- Correct the site's quick reference for Boss strikes to "3+".
- Settle Mental & Pressure "Lose → Strike" against the core rule "Risk 1 Strike". The kernel follows the core rule.
- The site has no licence statement. The manifest records "Free to play; author's own rules (no licence stated)" until a licence is published.
- "max 3–4 Masteries" at levels 6–7 is unclear. The kernel doesn't enforce a Mastery cap after level 1.
