# Navigation and look-and-feel baseline: results (WS1, #5431)

Part of #5424 (WS1, #5428). This is the measured starting point that the final #5424 check is compared against. It describes the product as it is today, before WS2 or WS3 change any measured screen.

- **Commit measured:** staging `f34a2b37d`, production build.
- **Screenshot set:** 288 images (6 screens × 3 themes × 3 vault sizes × 4 widths, AI on and off). It is stored outside git, in `/home/espen/baselines/5431-f34a2b37d/` on the owner's machine, with an `index.md` listing every file. Uploading it to R2 is a follow-up (see §4); nothing in this repository links to an image.
- **How to reproduce:** `bun run test:screenshots` in `apps/web` (see `apps/web/tests/screenshots/README.md`, PR #5448).
- **Tasks and map:** `docs/ia/navigation-baseline.md` (PR #5444).

## Independence limitation

The scores below are a **draft by the same author who wrote the #5430 navigation proposal and who would implement WS2**. They are not independent. Before agreeing the baseline, the owner (or a reviewer who has not seen the exit targets) should score the same screenshots blind, and any difference of one point or more should be settled by looking at the image, not by averaging. Scores for dimensions I could not measure from this set are marked as carried over.

## 1. Reachability: Graph, Search and Create on every standard view

The rule from #5424: each is one tap or click, with no drawer or More menu in the way. Probed with the small vault, nothing opened first.

| View      | Width | Graph | Search | Create |
| --------- | ----- | ----- | ------ | ------ |
| graph     | 360   | yes   | yes    | yes    |
| graph     | 1440  | yes   | yes    | yes    |
| table     | 360   | yes   | yes    | **no** |
| table     | 1440  | yes   | yes    | yes    |
| map       | 360   | yes   | yes    | **no** |
| map       | 1440  | yes   | yes    | yes    |
| timeline  | 360   | yes   | yes    | **no** |
| timeline  | 1440  | yes   | yes    | yes    |
| canvas    | 360   | yes   | yes    | yes    |
| canvas    | 1440  | yes   | yes    | yes    |
| play      | 360   | yes   | yes    | **no** |
| play      | 1440  | yes   | yes    | yes    |
| tables    | 360   | yes   | yes    | **no** |
| tables    | 1440  | yes   | yes    | yes    |
| adventure | 360   | yes   | yes    | **no** |
| adventure | 1440  | yes   | yes    | yes    |

6 missing: table@360 create, map@360 create, timeline@360 create, play@360 create, tables@360 create, adventure@360 create.

**Reading:** Graph and Search pass everywhere. Create passes everywhere on desktop, and on the phone only on Graph and Canvas, where a floating "+" exists. The header Create button is hidden below the `lg` breakpoint, and the "+" is drawn by those two views only. The rule therefore fails on six of the eight views at 360px, all for the same reason.

## 2. Task walkthrough

The 11 tasks from #5430, performed by script against today's product. Taps count each tap or click; typing counts as one. A step whose control does not exist is recorded as `step-failed` and is not worked around.

| Task                              | Form    | AI  | Taps        | Outcome     | Evidence                                             |
| --------------------------------- | ------- | --- | ----------- | ----------- | ---------------------------------------------------- |
| T1 Find an entity                 | phone   | on  | 3           | done        | /table, dialog "Mira Vale"                           |
| T1 Find an entity                 | phone   | off | 3           | done        | /table, dialog "Mira Vale"                           |
| T1 Find an entity                 | desktop | on  | 3           | done        | /table, dialog "Mira Vale"                           |
| T1 Find an entity                 | desktop | off | 3           | done        | /table, dialog "Mira Vale"                           |
| T2 Create an entity               | phone   | on  | 2           | done        | /, dialog "What do you want to create?"              |
| T2 Create an entity               | phone   | off | 2           | done        | /, dialog "What do you want to create?"              |
| T2 Create an entity               | desktop | on  | 1           | done        | /table, dialog "What do you want to create?"         |
| T2 Create an entity               | desktop | off | 1           | done        | /table, dialog "What do you want to create?"         |
| T3a Prepare content: generator    | phone   | on  | 2           | done        | /table, dialog "Generate"                            |
| T3a Prepare content: generator    | phone   | off | 2           | done        | /table, dialog "Generate"                            |
| T3a Prepare content: generator    | desktop | on  | 1           | done        | /table, dialog "Generate"                            |
| T3a Prepare content: generator    | desktop | off | 1           | done        | /table, dialog "Generate"                            |
| T3b Prepare content: random table | phone   | on  | 2           | done        | /tables                                              |
| T3b Prepare content: random table | phone   | off | 2           | done        | /tables                                              |
| T3b Prepare content: random table | desktop | on  | 1           | done        | /tables                                              |
| T3b Prepare content: random table | desktop | off | 1           | done        | /tables                                              |
| T4 Open a map or the VTT          | phone   | on  | 1           | done        | /map                                                 |
| T4 Open a map or the VTT          | phone   | off | 1           | done        | /map                                                 |
| T4 Open a map or the VTT          | desktop | on  | 1           | done        | /map                                                 |
| T4 Open a map or the VTT          | desktop | off | 1           | done        | /map                                                 |
| T5 Start or resume solo play      | phone   | on  | 2           | done        | /play                                                |
| T5 Start or resume solo play      | phone   | off | 2           | done        | /play                                                |
| T5 Start or resume solo play      | desktop | on  | 1           | done        | /play                                                |
| T5 Start or resume solo play      | desktop | off | 1           | done        | /play                                                |
| T6 Start or resume AI GM play     | phone   | on  | 3           | done        | /adventure                                           |
| T6 Start or resume AI GM play     | phone   | off | 2 (stopped) | step-failed | step 3 not found: {"testId":"play-adventure-mode"}   |
| T6 Start or resume AI GM play     | desktop | on  | 2           | done        | /adventure                                           |
| T6 Start or resume AI GM play     | desktop | off | 1 (stopped) | step-failed | step 2 not found: {"testId":"play-adventure-mode"}   |
| T7 Ask Cif for help               | phone   | on  | 1           | done        | /table                                               |
| T7 Ask Cif for help               | phone   | off | 0 (stopped) | step-failed | step 1 not found: {"testId":"help-assistant-button"} |
| T7 Ask Cif for help               | desktop | on  | 1           | done        | /table                                               |
| T7 Ask Cif for help               | desktop | off | 0 (stopped) | step-failed | step 1 not found: {"testId":"help-assistant-button"} |
| T8 Ask the Lore Oracle a question | phone   | on  | 1           | done        | /table                                               |
| T8 Ask the Lore Oracle a question | phone   | off | 1           | done        | /table                                               |
| T8 Ask the Lore Oracle a question | desktop | on  | 1           | done        | /table                                               |
| T8 Ask the Lore Oracle a question | desktop | off | 1           | done        | /table                                               |
| T9 Find Settings                  | phone   | on  | 2           | done        | /table                                               |
| T9 Find Settings                  | phone   | off | 2           | done        | /table                                               |
| T9 Find Settings                  | desktop | on  | 1           | done        | /table                                               |
| T9 Find Settings                  | desktop | off | 1           | done        | /table                                               |
| T10 Roll dice                     | phone   | on  | 1           | done        | /table                                               |
| T10 Roll dice                     | phone   | off | 1           | done        | /table                                               |
| T10 Roll dice                     | desktop | on  | 1           | done        | /table                                               |
| T10 Roll dice                     | desktop | off | 1           | done        | /table                                               |

**Reading:**

- Every task completes with AI on, on both form factors.
- Phone is slower than desktop for T2 (2 taps against 1), T3a, T3b, T5 and T9 (2 against 1) and T6 (3 against 2). Search (T1) is 3 on both.
- **With AI off**, T6 (AI GM) and T7 (Cif) cannot be started: the entry points are absent, not disabled, so the product does not say why. This is consistent with the AI-off rule in #5430, and the baseline records it as today's behaviour.
- Not walked, because the fixtures do not exist yet: resuming a saved adventure, a map with a VTT session, and the three guest cases (published-world visitor, live-session player, shared-vault member).

## 3. Rubric scores (draft)

Scale and dimensions: `docs/usability-look-feel-assessment-2026-11-12.md` (0 broken, 1 poor, 2 works with clear problems, 3 good, 4 excellent). "Seen" lists the screenshots I looked at for the dimension; I did not look at all 288 individually, and nothing here was judged from a single image. November scores are shown for reference only.

| Dimension                  | Nov | Baseline        | Evidence                                                                                                                                                                                                                                                                                                                                                              |
| -------------------------- | --- | --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Finding things             | 2   | **2**           | Search and Graph are one tap everywhere. Create is not on six of eight views at 360px (§1). On the phone, the bar has eight icons with no labels, and the other items sit in a drawer; Settings takes two taps (T9). Seen: `graph__gm__fantasy__small__360`, `table__gm__workspace__small__360`, `adventure__gm__fantasy__small__1440`.                               |
| Effort for common tasks    | 2   | **2**           | Phone costs one extra tap on six of eleven tasks (T2, T3a, T3b, T5, T6, T9), and the AI GM takes three (§2). Nothing needs more than three.                                                                                                                                                                                                                           |
| Feedback and recovery      | 1   | **1 (carried)** | Empty states are clear and offer a next step ("Your graph is empty" with Create and Populate; "No active map" with Upload; "No matching events" with advice), seen in `graph__gm__scifi__empty__390`, `map__gm__scifi__small__360`, `timeline__gm__fantasy__small__1440`. Failure and error states were not captured, so the November score is kept, not re-measured. |
| Knowing where you are      | 2   | **2**           | The phone bar highlights the current view, but the header shows only "CC", and the Map has no title (`map__gm__scifi__small__360`) while the Table has "ENTITY TABLE". Views reached from the drawer have no highlight in the bar.                                                                                                                                    |
| Wording                    | 2   | **2**           | A mix of plain and internal terms in the same header: "Guided / Full toolbox", "Chronicles", "Manage vault", "Adventure archive", "CC". Seen in the 1440 desktop shots.                                                                                                                                                                                               |
| Visual hierarchy           | 2   | **2**           | On desktop the header carries about nine controls at similar weight, with Create the only filled one (`adventure__gm__fantasy__small__1440`). The phone header is calm.                                                                                                                                                                                               |
| Typography                 | 2   | **2**           | Spaced, monospaced capitals for titles and tabs with a readable body face; consistent across the screens seen. Low confidence: little of the set shows long text.                                                                                                                                                                                                     |
| Spacing and density        | 2   | **2**           | At 360px the Table's filter chip overlaps its neighbour and "Saved views" wraps onto two lines (`table__gm__workspace__small__360`). At 1440px the search box is cut to "Sea" (`timeline__gm__fantasy__small__1440`).                                                                                                                                                 |
| Colour and theme character | 3   | **3**           | Each theme is distinct and holds together within the content area: parchment and gold, neon green on black. Workspace was seen in one screenshot only.                                                                                                                                                                                                                |
| Polish                     | 2   | **2**           | The clipped filter chip and truncated search are visible defects on the first screens a user sees.                                                                                                                                                                                                                                                                    |
| Cohesion                   | 2   | **2**           | In Sci-fi the content is green but the header icons, logo and active bar tab stay amber (`map__gm__scifi__small__360`, `graph__gm__scifi__empty__390`). The phone header and the desktop header show different sets of controls with different weights.                                                                                                               |

**Against the exit criteria:** Finding things and Cohesion must reach 3 and be no lower than these baselines. Both start at 2, so both need to improve. No dimension is allowed to fall below its baseline.

## 4. Agreement

Agreed by the owner on 2026-12-02, recorded on #5428.

1. **Scores:** the draft in §3 is accepted as the baseline. The owner reviewed it and did not score separately, so the limitation above stands. To offset it, the final #5424 check re-runs the same scripts and matrix, every final score cites a screenshot or measurement, and a score can only rise where the defect it cites is gone.
2. **Target for WS2:** the measured gaps in §1 and §2, first of all a one-tap Create on every standard view at 360px.
3. **Out of scope for this baseline:** error states, saved adventures, the VTT map and the three guest cases. Each is measured when WS2 changes it.
4. **Screenshot set:** kept on the owner's machine for now; uploading it to R2 is a follow-up.
