# Navigation baseline (WS1 B, #5430)

Part of #5428 / #5424. **Status: draft. Section 1 (inventory) is partly traced; sections 2 to 6 are not started.**
Nothing here changes product code. The owner signs this off before WS2 starts.

Method: read from the code on `staging` (`nav-items.ts`, `ActivityBar.svelte`, `MobileMenu.svelte`, `AppHeader.svelte`,
`GlobalModalProvider.svelte`, `modal-ui.svelte.ts`, `layout-ui.svelte.ts`, `NavigationShortcuts.svelte`, `routes/(app)/`),
then checked in the real app with the #5429 screenshot tool (production build, 360px, small vault).
"Traced" means the reach path was read in code; "not traced" means a route or modal exists but how a user gets there is
still to be confirmed.

## 0. Findings so far

### The one-tap rule at 360px fails today for Create

Graph, Search and Create must each be one tap away on every standard view. Measured at 360px:

| View (small vault) | Graph            | Search           | Create                                                  |
| ------------------ | ---------------- | ---------------- | ------------------------------------------------------- |
| Graph (`/`)        | bottom bar       | header icon      | floating "+" button                                     |
| Table              | bottom bar       | header icon      | **none**                                                |
| Map                | bottom bar       | header icon      | **none**                                                |
| Timeline           | bottom bar       | header icon      | **none**                                                |
| Adventure/Play     | bottom bar       | header icon      | **none**                                                |
| Canvas             | not captured yet | not captured yet | has a Create control in `CanvasHUD.svelte` (to confirm) |

Why: the header Create button is `hidden lg:flex` (`AppHeader.svelte`), so it only exists from the `lg` breakpoint up. On
phones, Create is mounted by individual views (`GraphView.svelte`, `CanvasHUD.svelte`, `EntityEmptyState.svelte`, the front
page), not by the shell. Search is shell-level (a header icon below `lg`), so it passes.

Evidence: `docs/ia` has no images (images are never committed). The captures are reproducible with
`SHOT_SCREENS=table,map,timeline,adventure SHOT_THEMES=workspace SHOT_WIDTHS=360 SHOT_VAULTS=small bun run test:screenshots`.

### Other things seen

- **Play is not in the phone bottom bar.** `nav-items.ts` marks Play (and Rolls & Decks, Generators, Shelf, Notes, Session
  Journal, Chat) as `placement: "overflow"`, so on a phone they are only in the menu drawer.
- The phone bottom bar has 8 slots in production: Graph, Map, Canvas, Timeline, Table, Entities, Oracle, and a Help/Cif ask
  button (hidden when the help assistant is unavailable). The dev server shows 7, so baselines must use a production build.
- The Table's filter button overlaps its neighbour at 360px ("Filters" is cut off). A visual defect, not a navigation one;
  noted for WS3.
- **Settings is reachable on phone only through the menu drawer**, and Search/Create/Dice/Front page through the header.

## 1. Inventory

Reach columns: **D** = desktop, **M** = phone. "Bar" is the Activity Bar (a vertical rail on desktop, the bottom bar on a
phone). "Drawer" is the phone menu drawer (`MobileMenu.svelte`).

### 1a. Navigation registry (`nav-items.ts`): one list feeding the bar and drawer

| id              | Label                             | Kind | Route / action                                 | D   | M               | AI       | Guest                           |
| --------------- | --------------------------------- | ---- | ---------------------------------------------- | --- | --------------- | -------- | ------------------------------- |
| graph           | Graph                             | view | `/` (or `/guest/[publishId]` in a guest world) | bar | bar             | no       | yes                             |
| map             | Map                               | view | `/map`                                         | bar | bar             | no       | yes                             |
| canvas          | Canvas                            | view | `/canvas`                                      | bar | bar             | no       | yes                             |
| timeline        | Timeline                          | view | `/timeline`                                    | bar | bar             | no       | yes                             |
| table           | Table                             | view | `/table`                                       | bar | bar             | no       | yes                             |
| adventure       | Play                              | view | `/play` (also active for `/adventure`)         | bar | **drawer only** | partly   | yes                             |
| random          | Rolls & Decks                     | view | `/tables` (also `/decks`)                      | bar | **drawer only** | no       | yes                             |
| explorer        | Entities                          | tool | toggles the Entity Explorer sidebar            | bar | bar             | no       | yes                             |
| oracle          | Oracle                            | tool | toggles the Lore Oracle sidebar                | bar | bar             | yes      | yes (limited to visible lore)   |
| generators      | Generators                        | tool | opens the generator workflow modal             | bar | **drawer only** | optional | **hidden**                      |
| shelf           | Shelf                             | tool | toggles the Shelf sidebar                      | bar | **drawer only** | no       | **hidden**                      |
| quicknote       | Notes                             | tool | toggles the QuickNote scratchpad               | bar | **drawer only** | no       | **hidden**                      |
| session-journal | Start/Open/Resume Session Journal | tool | opens the journal tab of the scratchpad        | bar | **drawer only** | no       | **hidden**                      |
| guest-chat      | Chat                              | tool | guest chat modal, or a main view in GM mode    | bar | **drawer only** | yes      | yes; hidden when AI is disabled |

Conditions: Generators also needs a vault that is ready for generators. Chat shows for guests, or when AI is not disabled.

### 1b. Shell controls outside the registry

| Control                     | Where                | D                          | M                    | Notes                                                          |
| --------------------------- | -------------------- | -------------------------- | -------------------- | -------------------------------------------------------------- |
| Menu (hamburger)            | header, left         | hidden                     | header               | opens the drawer                                               |
| Dice roller                 | header, left         | header                     | header               | hidden in Guided Mode; opens `DiceModal`                       |
| Front page (brand)          | header               | header                     | header               | `openFrontPage()`                                              |
| Search                      | header               | search field (`lg`+)       | search icon          | opens `SearchModal`                                            |
| Create                      | header               | button (`lg`+ only)        | **not in the shell** | opens the intent create menu; phone Create is per view         |
| Settings                    | header               | gear                       | drawer               | `toggleSettings("vault")`                                      |
| Explore public worlds       | header               | link to `/worlds`          | drawer               | marketing route                                                |
| Help / Cif ask              | bar (bottom of rail) | bar                        | bar                  | `HelpAskButton`; hidden when the help assistant is unavailable |
| Help and legal              | drawer               | via Settings "help" tab    | drawer               | `openSettings("help")`                                         |
| Privacy, Terms, Patreon     | drawer               | not traced                 | drawer               | marketing routes / external                                    |
| Guest header (guest worlds) | header               | Explore worlds, Help/legal | not traced           | replaces the GM header actions                                 |

### 1c. App routes (`routes/(app)/`)

| Route                                                                   | Reach (traced)                                                                               | Notes                          |
| ----------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------ |
| `/`                                                                     | bar (Graph); front page in front of it on first visit                                        | the main workspace             |
| `/map`, `/map/initiative`                                               | `/map`: bar. `/map/initiative`: **not traced**                                               |                                |
| `/canvas`, `/canvas/[slug]`                                             | `/canvas`: bar. `[slug]`: **not traced**                                                     | canvas selector modal likely   |
| `/timeline`, `/table`                                                   | bar                                                                                          |                                |
| `/play`, `/adventure`                                                   | `/play`: bar (desktop), drawer (phone). `/adventure`: **not traced** (Play is active for it) | entry choices, resume          |
| `/tables`, `/decks`                                                     | `/tables`: bar (desktop), drawer (phone). `/decks`: **not traced**                           | share one nav slot             |
| `/oracle`                                                               | **not traced** (the Oracle is also a sidebar tool and a window)                              |                                |
| `/dice`                                                                 | **not traced** (the dice roller is also a header modal)                                      |                                |
| `/help`, `/help/[slug]`                                                 | **not traced**                                                                               |                                |
| `/cif` (root route, outside `(app)`)                                    | **not traced**                                                                               |                                |
| `/import`                                                               | **not traced**                                                                               |                                |
| `/templates`, `/templates/[listingId]`, `/templates/entity/[listingId]` | **not traced**                                                                               |                                |
| `/join`                                                                 | **not traced**                                                                               | VTT player join (a guest case) |
| `/guest`, `/guest/[publishId]`                                          | deep link / published-world visitor                                                          | guest case 1                   |
| `/vault/[id]`, `/vault/[id]/entity/[entityId]`                          | **not traced**                                                                               | full entity view               |
| `/admin/cloud-backup`, `/admin/vaults`                                  | **not traced**                                                                               | likely admin only              |
| `(marketing)/*`                                                         | out of scope (WS5)                                                                           |                                |

### 1d. Sidebar tools (`SidebarTool`)

`oracle`, `explorer`, `shelf`. One is active at a time. Reached from the bar (registry items above).

### 1e. Settings tabs (`SettingsTab`)

`vault`, `intelligence`, `schema`, `templates`, `theme`, `publishing`, `about`, `help`. The modal opens on `vault`.
Help and legal content lives in the Settings "help" tab, and is also in the phone drawer.

### 1f. Modals and overlays mounted by `GlobalModalProvider`

Destinations (with their own purpose), by how they are opened. Confirmations, toasts and the debug console are excluded by the
inventory rule.

| Modal                                                  | Opened by                                  | AI       | Guest         |
| ------------------------------------------------------ | ------------------------------------------ | -------- | ------------- |
| Search                                                 | header                                     | no       | yes           |
| Settings                                               | header / drawer / bar help                 | no       | partly        |
| Zen mode (full entity view)                            | entity select, `openZenMode`               | no       | yes           |
| Lore Oracle window                                     | Oracle tool                                | yes      | yes (limited) |
| Dice                                                   | header                                     | no       | yes           |
| Vault switcher                                         | vault controls                             | no       | no            |
| Share                                                  | vault actions                              | no       | no            |
| Generator workflow                                     | Generators tool, entity actions            | optional | no            |
| Intent create menu                                     | header Create (`lg`+), entity empty states | no       | no            |
| Mobile create sheet                                    | graph/canvas phone controls                | no       | no            |
| Canvas selector                                        | canvas actions                             | no       | no            |
| Merge nodes, Bulk label, Related entity, Parent picker | entity/graph actions                       | no       | no            |
| Revision instruction, Image prompt review              | entity actions                             | yes      | no            |
| Report panel, Lore merge                               | entity/graph actions                       | partly   | no            |
| Sound bite                                             | entity actions                             | no       | yes           |
| Quick start, Vault theme prompt                        | first-run                                  | no       | no            |
| Changelog                                              | footer / about                             | no       | yes           |
| Tour overlay                                           | help                                       | no       | yes           |

**Caveat:** the "Opened by" column for rows after Generator workflow is inferred from the store method names and where the
components sit, and has not been clicked through. #5431 and the paper test must confirm each.

Not yet traced: the modals not mounted by the global provider (for example stat-block import, silhouette picker, lightbox,
any in-route dialogs), and the VTT and AI GM surfaces.

### 1g. Keyboard shortcuts

Traced so far: `Shift + ←` / `Shift + →` for entity back/forward (`NavigationShortcuts.svelte`, ignored in inputs and when a
modal is open). Not traced: any other global shortcuts (search, create, settings).

## 2. View classification

**Standard** views must have Graph, Search and Create one tap away (see the rule in #5424). **Focused** and **restricted** views may
omit some of them, with a stated reason. Confidence is how sure I am from the code: "read" means read in code, "seen" means seen
in a screenshot, "assumed" means proposed and still to be confirmed by #5431.

### Guest and member cases

There are three, not two. The original issue text had the third wrong (it called `/join` a VTT join).

| Case                    | How it starts                                                                     | What it is                                                                                          |
| ----------------------- | --------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| Published-world visitor | `/guest/[publishId]`                                                              | read-only visitor to a published world; AI Oracle limited to visible lore                           |
| Live-session player     | `?shareId=…` (P2P guest, `GuestSessionBootstrap`), then the view follows the host | a player in a host's live session; sees what the host shares                                        |
| Shared-vault member     | `/join` with a group link                                                         | a member with editor rights on a shared vault; **a full GM-style workspace, not a restricted view** |

### Classification

| View                                                           | Variant              | Class                                  | Reason                                                                                                                                                                                       | Confidence                                            |
| -------------------------------------------------------------- | -------------------- | -------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Graph `/`                                                      | GM                   | standard                               |                                                                                                                                                                                              | read, seen                                            |
| Table, Timeline                                                | GM                   | standard                               |                                                                                                                                                                                              | read, seen                                            |
| Map `/map`                                                     | GM, not in a session | standard                               | default from #5424                                                                                                                                                                           | read, seen                                            |
| Canvas `/canvas`                                               | GM                   | standard                               |                                                                                                                                                                                              | read                                                  |
| Play `/play` and Adventure entry `/adventure`                  | GM                   | standard                               | default from #5424 (non-immersive)                                                                                                                                                           | read, seen                                            |
| Rolls & Decks `/tables`, `/decks`                              | GM                   | standard                               |                                                                                                                                                                                              | read                                                  |
| Entity full view (Zen mode / `/vault/[id]/entity/[entityId]`)  | GM                   | **focused**                            | reading or editing one entity; it is a modal over a view, which stays underneath                                                                                                             | read                                                  |
| Entity explorer workspace (`mainViewMode: "focus"`)            | GM                   | **focused**                            | full-width entity browsing replaces the view                                                                                                                                                 | read                                                  |
| Map in a live VTT session (`/map`, `/map/initiative`)          | GM                   | **focused**                            | the table is the task; the map can take the screen. **Decided:** the shell is visible by default, the GM can hide it, and one tap restores it                                                | decided; behaviour to build (not verified in the app) |
| Active AI GM / solo session surface                            | GM                   | **standard**                           | **Decided:** no "immersive" mode exists in code, so the session is standard and meets the one-tap rule. Only a fullscreen story mode the user opts into would be focused (none exists today) | decided                                               |
| Settings modal                                                 | any                  | not a view                             | a modal over any view                                                                                                                                                                        | read                                                  |
| Published-world visitor (all views)                            | restricted           | **restricted**                         | read-only: no Create, no Generators, no Shelf, no Notes, no Journal                                                                                                                          | read                                                  |
| Live-session player (all views)                                | restricted           | **restricted**                         | the host drives the view; no vault editing. **Decided:** Search and a one-tap way to leave the session are guaranteed; Graph and Create are not                                              | decided; "Leave session" must be confirmed to exist   |
| Shared-vault member                                            | GM-style             | standard                               | full workspace                                                                                                                                                                               | read                                                  |
| `/import`, `/templates*`, `/help*`, `/cif`, `/oracle`, `/dice` |                      | **rule decided, pages not yet traced** | **Decided:** a page reachable from the navigation map is standard; a page reached only by a link or a task flow is focused, with a stated reason                                             | rule decided                                          |
| `/join`, `/admin/*`                                            |                      | **focused** (proposed)                 | reached by a link or an admin task, not from the nav                                                                                                                                         | assumed                                               |

### What changes for restricted views

Create is not offered to guests today (the header shows Explore worlds and Help instead), so the one-tap Create rule cannot apply
to restricted views.

- **Published-world visitor:** Graph and Search are one tap; Create is absent by design.
- **Live-session player:** Search and a way to leave are one tap; Graph and Create are not guaranteed, because the host drives
  the view.

### Open points

- Verify in the app that a live-session player has a one-tap way to leave. If not, that is a gap for WS2.
- Whether a "hide interface" control for the VTT Map exists today. If not, it is new work for WS2, noted in section 4.
- The P2P join needs a running host to capture on a phone, so the live-session player is only paper-tested.

## 3. Task list, 4. Navigation map, 5. Screenshot click paths, 6. Paper test

Not started. Needs the decisions below.

## Decisions made

Made by the owner while drafting; the navigation map (section 4) is built on them.

1. **Phone Create is shell-level, in the header**, next to Search, on every view. The rule then holds by construction, and a new
   view cannot forget it. Header slots at 360px (menu, brand, search, create) need to be checked in the sketch.
2. **The phone bottom bar becomes activity-based**: World (lands on Graph), Prepare, Play, Utilities. Views such as Map, Canvas,
   Timeline and Table move inside World. Play gets a first-class slot. This replaces the per-view icons, so WS2 carries the
   largest part of the redesign.
3. **Dice moves under Play, with a quick roll control inside Play.** This frees a header slot for Create. Rolling from other
   views takes more taps; the paper test must record this and say whether it is acceptable.

4. **World switches views with a fixed segmented switcher under the header** (Graph, Map, Canvas, Timeline, Table), on every World
   view. All five are one tap, and Graph is always one tap. Costs about 44px of height on every World screen.
5. **Entities lives in World; the Lore Oracle is reachable from World and Prepare** (AI GM stays in Play). Each needs an
   AI-disabled and guest state in section 4.
6. **Cif lives under Utilities for now**, with Settings, Help, Shelf, Notes and the legal links. It is not a floating button.
   Asking Cif takes two taps from a view (Utilities, then Cif), against one today. **To revisit** once the paper test shows
   whether that hurts first-time users; a fixed one-tap Cif was the alternative.
7. **At 360px the header is menu, brand, Search and Create, and nothing floats.** The Graph's own floating "+" is removed because
   Create is now in the header.

Still to resolve in section 4 (not decided):

- What Cif looks like in Utilities with AI disabled and in guest mode (the help assistant can be unavailable).
- The desktop equivalent: the labelled rail grouped by activity, and compact mode.
- The `activity` values (`world | prepare | play | utility`) and group labels WS2 fixes in code.
