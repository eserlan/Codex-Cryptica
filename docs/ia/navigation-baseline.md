# Navigation baseline (WS1 B, #5430)

Part of #5428 / #5424. **Status: complete draft for owner review. Not signed off. Guest, AI-disabled and desktop paper tests, and several "not traced" cells, remain.**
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

| Route                                                                   | Reach (traced)                                                                                                                                                                                                                                                              | Notes                                                                                                    |
| ----------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `/`                                                                     | bar (Graph); front page in front of it on first visit                                                                                                                                                                                                                       | the main workspace                                                                                       |
| `/map`, `/map/initiative`                                               | `/map`: bar. `/map/initiative`: from the VTT initiative panel                                                                                                                                                                                                               |                                                                                                          |
| `/canvas`, `/canvas/[slug]`                                             | `/canvas`: bar. `[slug]`: from the canvas selector modal                                                                                                                                                                                                                    |                                                                                                          |
| `/timeline`, `/table`                                                   | bar                                                                                                                                                                                                                                                                         |                                                                                                          |
| `/play`, `/adventure`                                                   | `/play`: bar (desktop), drawer (phone). On `/play`, the Adventure link opens `/adventure` when AI is enabled; it says "Resume your adventure" when an active session exists and "Let the Oracle run the game" otherwise. Guests and AI-disabled users do not see this link. | `AdventureSurface` restores an active session with `openActive(...)`; there is no session picker         |
| `/tables`, `/decks`                                                     | `/tables`: bar (desktop), drawer (phone). `/decks`: the Rolls & Decks workspace header                                                                                                                                                                                      | share one nav slot                                                                                       |
| `/oracle`                                                               | Oracle pop-out window only (`window.open` from the Oracle sidebar and window)                                                                                                                                                                                               | The Oracle also exists as a sidebar tool and a window                                                    |
| `/dice`                                                                 | The header Dice button opens `DiceModal`; its "Pop out into new window" control opens `/dice` with the selected tab (`?tab=decks` or `?tab=tables`; Dice has no tab parameter).                                                                                             | Standalone Play Tools window for drawing/rolling; `/tables` and `/decks` retain their authoring controls |
| `/help`, `/help/[slug]`                                                 | deep link; Help also opens as the Settings "help" tab                                                                                                                                                                                                                       | Documentation, selected by URL hash                                                                      |
| `/cif` (root route, outside `(app)`)                                    | Cif pop-out window only                                                                                                                                                                                                                                                     | Cif's own window; the conversation lives in the main window                                              |
| `/import`                                                               | deep link; the same importer is in Settings (vault tab)                                                                                                                                                                                                                     | Archive importer                                                                                         |
| `/templates`, `/templates/[listingId]`, `/templates/entity/[listingId]` | Explore section link, and from the entity-template toolbar in Settings                                                                                                                                                                                                      | Community templates                                                                                      |
| `/join`                                                                 | shared-vault group link                                                                                                                                                                                                                                                     | shared-vault member entry with editor access; live-session players use `?shareId=…`                      |
| `/guest`, `/guest/[publishId]`                                          | deep link / published-world visitor                                                                                                                                                                                                                                         | guest case 1                                                                                             |
| `/vault/[id]`, `/vault/[id]/entity/[entityId]`                          | **not traced**                                                                                                                                                                                                                                                              | full entity view                                                                                         |
| `/admin/cloud-backup`, `/admin/vaults`                                  | **not traced**                                                                                                                                                                                                                                                              | likely admin only                                                                                        |
| `(marketing)/*`                                                         | out of scope (WS5)                                                                                                                                                                                                                                                          |                                                                                                          |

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

| View                                                          | Variant                                                 | Class                                              | Reason                                                                                                                                                                                                                                                                                                          | Confidence                                            |
| ------------------------------------------------------------- | ------------------------------------------------------- | -------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------- |
| Graph `/`                                                     | GM                                                      | standard                                           |                                                                                                                                                                                                                                                                                                                 | read, seen                                            |
| Table, Timeline                                               | GM                                                      | standard                                           |                                                                                                                                                                                                                                                                                                                 | read, seen                                            |
| Map `/map`                                                    | GM, not in a session                                    | standard                                           | default from #5424                                                                                                                                                                                                                                                                                              | read, seen                                            |
| Canvas `/canvas`                                              | GM                                                      | standard                                           |                                                                                                                                                                                                                                                                                                                 | read                                                  |
| Play `/play` and Adventure entry `/adventure`                 | GM                                                      | standard                                           | default from #5424 (non-immersive)                                                                                                                                                                                                                                                                              | read, seen                                            |
| Rolls & Decks `/tables`, `/decks`                             | GM                                                      | standard                                           |                                                                                                                                                                                                                                                                                                                 | read                                                  |
| Entity full view (Zen mode / `/vault/[id]/entity/[entityId]`) | GM                                                      | **focused**                                        | reading or editing one entity; it is a modal over a view, which stays underneath                                                                                                                                                                                                                                | read                                                  |
| Entity explorer workspace (`mainViewMode: "focus"`)           | GM                                                      | **focused**                                        | full-width entity browsing replaces the view                                                                                                                                                                                                                                                                    | read                                                  |
| Map in a live VTT session (`/map`, `/map/initiative`)         | GM                                                      | **focused**                                        | the table is the task; the map can take the screen. **Decided:** the shell is visible by default, the GM can hide it, and one tap restores it                                                                                                                                                                   | decided; behaviour to build (not verified in the app) |
| Active AI GM / solo session surface                           | GM                                                      | **focused on phone or when fullscreen is enabled** | On phones the active session is a viewport-filling modal dialog over the shell, so Graph, Search and Create are unavailable until leaving it. On desktop it is embedded in the app; the fullscreen control is an opt-in desktop control. The standard-view one-tap target applies to the non-session Play view. | read                                                  |
| Settings modal                                                | any                                                     | not a view                                         | a modal over any view                                                                                                                                                                                                                                                                                           | read                                                  |
| Published-world visitor (all views)                           | restricted                                              | **restricted**                                     | read-only: no Create, no Generators, no Shelf, no Notes, no Journal                                                                                                                                                                                                                                             | read                                                  |
| Live-session player (all views)                               | restricted                                              | **restricted**                                     | the host drives the view; no vault editing. **Decided:** Search and a one-tap way to leave the session are guaranteed; Graph and Create are not                                                                                                                                                                 | decided; "Leave session" must be confirmed to exist   |
| Shared-vault member                                           | GM-style                                                | standard                                           | full workspace                                                                                                                                                                                                                                                                                                  | read                                                  |
| `/import`                                                     | deep link; the same importer is in Settings (vault tab) | Archive importer                                   |
| `/join`, `/admin/*`                                           |                                                         | **focused** (proposed)                             | reached by a link or an admin task, not from the nav                                                                                                                                                                                                                                                            | assumed                                               |

### What changes for restricted views

Create is not offered to guests today (the header shows Explore worlds and Help instead), so the one-tap Create rule cannot apply
to restricted views.

- **Published-world visitor:** Graph and Search are one tap; Create is absent by design.
- **Live-session player:** Search and a way to leave are one tap; Graph and Create are not guaranteed, because the host drives
  the view.

### Open points

- **"Leave session" exists, but where a live-session player finds it is not verified.** `p2pGuestService.leaveSession()` is called
  from `VaultControls.svelte` behind `vault.isGuest`. Whether `VaultControls` is mounted in the shell (one tap) or only in a panel
  needs checking in the app. If it is in a panel, it is a gap for WS2.
- **No "hide interface" control exists for the VTT Map.** The only fullscreen code is the browser auto-fullscreen setting. It
  is new work for WS2, noted in section 4.
- The P2P join needs a running host to capture on a phone, so the live-session player is only paper-tested.

## 3. Task list

Counting rules are in #5430. "Today" taps are derived from the code (phone, GM, AI on, small vault), not measured. #5431
measures them with the screenshot tool and a person.

| #   | Task                           | Start state       | Success state                    | Fixture      |
| --- | ------------------------------ | ----------------- | -------------------------------- | ------------ |
| T1  | Find an entity                 | any standard view | the entity is open               | small        |
| T2  | Create an entity               | any standard view | the new-entity form is open      | small        |
| T3a | Prepare content: generator     | any standard view | the generator workflow is open   | small        |
| T3b | Prepare content: random table  | any standard view | a random table is open           | small        |
| T4  | Open a map or the VTT          | any standard view | the map view is showing          | small        |
| T5  | Start or resume solo play      | any standard view | the solo play hub is open        | small        |
| T6  | Start or resume AI GM play     | any standard view | the AI GM entry choices are open | small, AI on |
| T7  | Ask Cif for help               | any standard view | Cif's input is ready             | small        |
| T8  | Ask the Lore Oracle a question | any standard view | the Oracle's input is ready      | small, AI on |
| T9  | Find Settings                  | any standard view | Settings is open                 | small        |
| T10 | Roll dice                      | any standard view | the dice roller is open          | small        |

Start states for the paper test are the Graph, the Table and the Play hub, since where you start decides the tap count.

## 4. Navigation map

### Activities and labels

| `activity` | Label     | Lands on             | Contains                                                                                                                                                    |
| ---------- | --------- | -------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `world`    | World     | Graph                | Graph, Map, Canvas, Timeline, Table (switcher); Entities; Lore Oracle                                                                                       |
| `prepare`  | Prepare   | the Generators entry | Generators, Random tables and decks (authoring), Templates, Lore Oracle                                                                                     |
| `play`     | Play      | the Play hub         | Solo play, AI GM, Dice and quick roll, Rolls & Decks (drawing), Session Journal, "Open VTT" (links to World > Map)                                          |
| `utility`  | Utilities | a list               | Settings, Help, Cif, Chat (GM main view or guest modal), Shelf, Notes, Import, Vault switcher, Share, Explore worlds, Changelog, Privacy, Terms, front page |

WS2 adds an `activity` field to `NavItem` next to `group` and `placement`; the bar and drawer group by it. Which route belongs
to which activity is data, not UI code.

### Destination for every inventory item

| Item                                                                                           | Home                                | Entry point                                                                                                                                  |
| ---------------------------------------------------------------------------------------------- | ----------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Graph, Map, Canvas, Timeline, Table                                                            | World                               | the switcher under the header                                                                                                                |
| Entities                                                                                       | World                               | last segments of the switcher row, after a divider (proposed)                                                                                |
| Lore Oracle                                                                                    | World and Prepare                   | same row in World; a button on the Prepare hub                                                                                               |
| Generators                                                                                     | Prepare                             | Prepare hub                                                                                                                                  |
| Random tables and decks                                                                        | Prepare (authoring), Play (drawing) | authoring uses `/tables` and `/decks`; drawing uses Play Tools (`/dice?tab=tables` or `?tab=decks`)                                          |
| Templates                                                                                      | Prepare                             | Prepare hub                                                                                                                                  |
| Play (solo), AI GM, Adventure                                                                  | Play                                | Play hub; its Adventure link opens `/adventure` when AI is enabled (resume link for an active session, entry link otherwise)                 |
| Dice, quick roll                                                                               | Play                                | Play hub, and a roll control on the Play screen                                                                                              |
| Session Journal                                                                                | Play                                | Play hub                                                                                                                                     |
| VTT                                                                                            | World > Map                         | "Open VTT" in Play links to Map                                                                                                              |
| Settings, Help, Cif, Chat                                                                      | Utilities                           | Utilities list's Chat item; it opens the GM main view or, in guest mode, the guest-chat modal. It is available to guests and AI-enabled GMs. |
| Shelf, Notes                                                                                   | Utilities                           | Utilities list                                                                                                                               |
| Import, vault switcher, Share, Changelog, front page, Explore, legal                           | Utilities                           | Utilities list                                                                                                                               |
| Search                                                                                         | the header, on every view           | header icon (phone), field (desktop `lg`+)                                                                                                   |
| Create                                                                                         | the header, on every view           | header button (phone and desktop)                                                                                                            |
| Oracle and Cif pop-outs                                                                        | not nav                             | a pop-out button inside each panel                                                                                                           |
| Modals opened from entities (merge, labels, parent, revisions, image prompt, sound bite, etc.) | not nav                             | opened from the entity or graph that needs them                                                                                              |

**Route boundary for WS2.** `/tables` and `/decks` provide authoring controls and stay available from Prepare. `/dice?tab=tables`
and `/dice?tab=decks` provide drawing controls from Play Tools. The shared concepts do not make these routes interchangeable;
do not consolidate them unless the authoring controls are included in the new surface.

### AI entry points

| Entry       | Home           | AI on           | AI disabled                                                            | Guest visitor                       | Live-session player |
| ----------- | -------------- | --------------- | ---------------------------------------------------------------------- | ----------------------------------- | ------------------- |
| Cif         | Utilities      | opens Cif       | hidden today when the help assistant is unavailable; Help (docs) stays | not traced                          | not traced          |
| Lore Oracle | World, Prepare | chat            | the entry stays, chat is off (today); wording to confirm               | limited to lore the visitor can see | not traced          |
| AI GM       | Play hub       | start or resume | the entry is hidden or marked off; solo play stays                     | not offered                         | not offered         |

"Not traced" cells are to be checked in the code and the app by #5431; they are not assumed.

### Phone, 360px

```text
Header (always):   [Menu] [CC brand]                     [Search] [Create]

World view:        [Graph|Map|Canvas|Time|Table| Entities|Oracle]
                   ---------------------------------------------
                                 current view
                   ---------------------------------------------
Bottom bar:        [ World ][ Prepare ][ Play ][ Utilities ]
```

- Graph, Search and Create are each one tap on every standard view: Graph in the World switcher (and World's bar slot), Search
  and Create in the header. On Prepare, Play and Utilities, World's bar slot is one tap to Graph.
- The switcher row is seven 44px segments, 308px, which fits in 328px (360px less the 16px gutters). It is proposed, not built.
- Nothing floats on top of the view (decision 7). The Graph's own "+" is removed.
- Menu (the drawer) keeps what is left: front page, vault switcher and legal links, so Utilities does not become a second drawer.

### Desktop

- **No visible labels on any bar** (owner, 2026-12-03). This replaces the epic's labelled rail and its compact toggle.
- **Rail:** icons with tooltips and accessible names, grouped by activity (World, Prepare, Play, Utilities) and separated
  by dividers. No group headings.
- **Rail order** (#5460): World (Graph, Map, Canvas, Timeline, Table, Entities, Oracle), Prepare (Rolls & Decks,
  Generators), Play (Play, Session Journal), then Utilities at the foot (Shelf, Notes, Chat, Cif). There is no Utilities
  button and no World switcher on desktop. With AI disabled, Cif's place opens the Utilities list, which says why.
- The same applies to the phone bar and the World switcher. Menus and lists keep their text.
- Search is the field in the header at `lg` and up; Create is the header button.

## 5. Screenshot click paths

Steps from a URL for the screens #5429 cannot yet reach. "Today" is the current app; "After WS2" changes with the map above.

| Screen            | Today                                                                                                                                                                              | After WS2                                                        |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Phone menu drawer | open the app, tap the hamburger                                                                                                                                                    | same                                                             |
| Oracle panel      | tap Oracle in the bar (toggles the sidebar)                                                                                                                                        | tap the Oracle segment in World, or the Oracle button in Prepare |
| Cif panel         | tap the Help/Cif button in the bar (when the help assistant is available)                                                                                                          | Utilities, then Cif                                              |
| Adventure resume  | open `/play`; tap "Resume your adventure" when an active session exists; `/adventure` restores it through `openActive(...)` (needs a saved-session fixture; **none exists yet**)   | Play, then the session                                           |
| Settings          | tap the gear (desktop) or Menu, then Settings (phone)                                                                                                                              | Utilities, then Settings                                         |
| Entity full view  | open `/table` and click the entity title link (the row background only selects it); this calls `openZenMode(...)`. Selecting a Graph node opens the side panel, not full Zen view. | same                                                             |
| VTT map           | open `/map`, upload a map, start a session (needs a map fixture; **none exists yet**)                                                                                              | World, Map, then start a session                                 |
| Create menu       | tap the header Create (desktop `lg`+); the Graph's "+" (phone)                                                                                                                     | header Create (phone and desktop)                                |

Two fixtures are missing and block capture: a saved adventure session, and a map with a VTT session. #5431 builds them.

## 6. Paper test

Taps from the start state to the success state, phone (360px), GM, AI on. "Today" comes from the code; "Proposed" from section 4.
For a fresh fixture, T1 includes opening Search, typing the target name (one step), and selecting the result. T3b requires a
random-table fixture and selecting a table after opening its list; the current small fixture has no random table, so it cannot
complete that task.

| Task                | Today                                                                           | Proposed (start on Graph)                 | Proposed (start in Play)                  | Verdict                                                                           |
| ------------------- | ------------------------------------------------------------------------------- | ----------------------------------------- | ----------------------------------------- | --------------------------------------------------------------------------------- |
| T1 Find an entity   | 3 (Search, type query, select result; fresh fixture)                            | 3                                         | 3                                         | same                                                                              |
| T2 Create an entity | 1 on Graph, none on Table, Map, Timeline, Adventure (must go to Graph first: 2) | 1                                         | 1                                         | better                                                                            |
| T3a Generator       | 2 (Menu, Generators)                                                            | 2 (Prepare, Generators)                   | 2                                         | same                                                                              |
| T3b Random table    | 3 (Menu, Rolls & Decks, select table; needs a random-table fixture)             | 3 (Prepare, authoring list, select table) | 3 (Prepare, authoring list, select table) | same; current small fixture cannot reach the success state                        |
| T4 Open the map     | 1 (Map in the bar)                                                              | 1 (switcher)                              | 2 (World, then Map)                       | **worse from Play**, because Map is a World view. Mitigation: "Open VTT" in Play  |
| T5 Solo play        | 2 (Menu, Play)                                                                  | 1 (Play)                                  | 0 (already there)                         | better                                                                            |
| T6 AI GM            | 3 (Menu, Play, choice)                                                          | 2                                         | 1                                         | better                                                                            |
| T7 Ask Cif          | 1 (bar)                                                                         | 2 (Utilities, Cif)                        | 2                                         | **worse**. Reason: owner decision 6; to revisit                                   |
| T8 Ask the Oracle   | 1 (bar)                                                                         | 1 (World segment)                         | 2 (World, Oracle)                         | **worse from Play and Utilities**. Reason: the Oracle is a World and Prepare tool |
| T9 Settings         | 2 (Menu, Settings)                                                              | 2 (Utilities, Settings)                   | 2                                         | same                                                                              |
| T10 Roll dice       | 1 (header)                                                                      | 2 (Play, Roll)                            | 1 (quick roll)                            | **worse from World**. Reason: owner decision 3                                    |

Dead ends found: none in the proposal. Today, T2 has no route from four standard views without going to Graph first.

Not yet paper-tested: the guest variants, AI disabled, desktop, and the live-session player; these need the "not traced" AI cells
above.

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
- The desktop equivalent: the rail grouped by activity.
- The `activity` values (`world | prepare | play | utility`) and group labels WS2 fixes in code.
