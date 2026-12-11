# WS3 baseline: measured quality (#5522)

Part of #5521 (WS3 of #5424). These are the numbers WS3 has to improve and must not make worse.

- **Commit measured:** staging `f6233045d`, production build, small vault, 2026-12-04.
- **Source:** `apps/web/scripts/screenshots/quality-baseline.json`; measures are defined in
  `apps/web/scripts/screenshots/quality.ts` and counted by `apps/web/tests/screenshots/quality.spec.ts`.
- **Repeatability:** two runs of the same build on one machine gave identical numbers for all 60 combinations.

## Numbers

One value means all three themes agree; three values are Ancient Parchment / Workspace / Sci-Fi Terminal. Lower is
better. Small targets are under 44px at 360 and under 24px at 1440. No surface scrolled sideways. Only what is on the
first screen is counted. The entity panel, full entity view and Settings are counted inside the panel or dialog only.

| Surface      | Width | Small targets | Small text | Capitals on controls | Contrast | Other axe | Cut text | Covered controls | Covered graph names |
| ------------ | ----- | ------------- | ---------- | -------------------- | -------- | --------- | -------- | ---------------- | ------------------- |
| graph        | 1440  | 7             | 12         | 10                   | 0        | 0         | 0        | 0                | 0                   |
| graph        | 360   | 0             | 7          | 2                    | 0        | 1         | 0        | 0                | 0                   |
| table        | 1440  | 40            | 17         | 8                    | 0        | 0         | 0        | 0                | 0                   |
| table        | 360   | 18            | 0          | 2                    | 0        | 1         | 0        | 0                | 0                   |
| timeline     | 1440  | 6             | 12         | 11                   | 0        | 0         | 0        | 0                | 0                   |
| timeline     | 360   | 4             | 0          | 5                    | 0        | 1         | 0        | 0                | 0                   |
| canvas       | 1440  | 6             | 8          | 8                    | 0        | 0         | 0        | 0                | 0                   |
| canvas       | 360   | 9             | 0          | 2                    | 0        | 1         | 0        | 0                | 0                   |
| map          | 1440  | 6             | 8          | 8                    | 0        | 0         | 0        | 0                | 0                   |
| map          | 360   | 0             | 0          | 2                    | 0        | 1         | 0        | 0                | 0                   |
| play         | 1440  | 6             | 8          | 7                    | 0        | 0         | 0        | 0                | 0                   |
| play         | 360   | 1             | 0          | 1                    | 0        | 1         | 0        | 0                | 0                   |
| tables       | 1440  | 10            | 18         | 16                   | 0        | 0         | 0        | 0                | 0                   |
| tables       | 360   | 11            | 0          | 11                   | 0        | 1         | 0        | 0                | 0                   |
| entity-panel | 1440  | 7             | 2          | 1                    | 0        | 0         | 0        | 0                | 0                   |
| entity-panel | 360   | 1             | 0          | 1                    | 0        | 0         | 0        | 0                | 0                   |
| entity-full  | 1440  | 3             | 4          | 6                    | 0        | 3         | 0        | 0                | 0                   |
| entity-full  | 360   | 5             | 0          | 5                    | 0        | 2         | 0        | 0                | 0                   |
| settings     | 1440  | 0             | 6          | 10                   | 0        | 0         | 0        | 0                | 0                   |
| settings     | 360   | 1             | 0          | 8                    | 0        | 0         | 0        | 0                | 0                   |

Updated by #5523, which fixed cut text, the Table search box, the covered graph name, the Settings and Rolls & Decks
contrast failures and the unnamed calendar toggle. Settings at 1440 shows two more capitals on controls because removing
the duplicate block moved the two backup buttons onto the first screen. The cut-text counter also stopped subtracting a
search input's padding twice.

Small text includes graph node names painted under 12px on screen. At 360px that is all seven names; they were added to
the baseline from a production build of the pull request branch.

A control counts as covered when something else lies over most of it. Controls that are only scrolled out of view, and
a dialog's own backdrop, are not counted.

## Entity views

Not measured in the first WS3 audit. Seen in one extra run with the default theme:

| Observation                                            | Panel 1440 | Panel 360 | Full view 1440 | Full view 360 |
| ------------------------------------------------------ | ---------- | --------- | -------------- | ------------- |
| Where the entity's text starts, on a 900px tall screen | 414px      | 469px     | 223px          | 750px         |

- On a phone, the full view puts labels, image buttons, a placeholder image and generate buttons above the text. This
  is the November finding U4, and it is still there.
- The desktop panel wraps its actions over two rows beside the name, and cuts off the last tab.
- Small targets include "Set parent" (16px tall) and "Add new connection" (14 to 16px tall).
- The "Revise Chronicle and Lore" button's accessible name does not match its visible text (axe,
  `label-content-name-mismatch`).

The layout decision #5521 deferred can now be made.

**Decided (#5820):** both entity views follow one Overview order, written down in
[the style guide](../STYLE_GUIDE.md#entity-overview-order). On a phone, labels and a bounded portrait come before the
text; the empty image placeholder, image buttons and suggestion controls are compact so they do not push the text far
down. #5589 had put the text first by moving the whole sidebar below it, which also buried the labels and portrait.

## Found while measuring

- **Table at 360px:** the search box was squeezed to nothing and its icon box lay over the Filters button. This was
  not in the audit; #5523 fixed it.

## Limits

- System fonts differ between machines. The numbers here are from a local run; the CI run on the pull request is the
  check on whether they hold there.
- Counts cannot judge hierarchy, the number of primary actions, or duplicated blocks.
- Guest views, saved adventures, a live VTT map and the large vault are not measured.

## Guidance alignment and gaps (#5527)

- **Icon-only navigation bars and rails (Owner Decision #5):** `docs/STYLE_GUIDE.md` §4 now matches the product:
  navigation bars and rails stay icons only, with `title` tooltips and `aria-label` accessible names. This is an
  intentional trade-off for workspace room and may limit the "Finding things" re-score in #5424.
- **No in-app footer:** `AppFooter` is removed from `(app)/+layout.svelte`, matching `docs/STYLE_GUIDE.md` §7. Privacy,
  Terms, Help, Generators, Explore and Patreon remain reachable through Settings (About / Help) on phone and desktop,
  preserving the `#5513` live-player rules. Public `(marketing)` pages keep `MarketingFooter` unchanged.
- **Other guidance gaps found during WS3:**
  - All-caps styling on buttons and controls vs. §6 sentence-case guidance (tracked in `quality-baseline.json`).
  - Graph node labels painted under 12px at 360px width vs. §6 minimum readable size.
  - Sub-24px desktop / sub-44px mobile touch targets on dense entity and table controls (tracked in `quality-baseline.json`).
