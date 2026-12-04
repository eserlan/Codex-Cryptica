# Navigation after WS2: results (#5453)

Part of #5424 (WS2, #5453). The same two measurements as the
[WS1 baseline](./baseline-results-2026-12.md), run after all nine WS2 children merged. This is not
the #5424 re-score: no rubric dimension was scored here.

- **Commit measured:** staging `8730fca75`, production build, 2026-12-04.
- **Tools:** the reachability probe and walkthrough in `apps/web/tests/screenshots/`; 60 of 60
  Playwright tests passed.

## 1. Reachability: Graph, Search and Create

All pass at 360px and 1440px on graph, table, map, timeline, canvas, play, tables, adventure and
decks. The baseline was missing Create at 360px on six views.

`/decks` was not in the probe's `STANDARD_VIEWS` list for this run. It was added temporarily and
probed separately against the same build; #5510 adds it to the list.

## 2. Task walkthrough

All 44 runs (11 tasks, phone and desktop, AI on and off) complete. At the baseline, 8 stopped
partway. With AI off, T6 (AI GM) and T7 (Cif) now end on the stated reason, which counts as done:
the AI feature itself stays off.

| Task                              | Form    | AI  | Taps | Outcome | Evidence                                     |
| --------------------------------- | ------- | --- | ---- | ------- | -------------------------------------------- |
| T1 Find an entity                 | phone   | on  | 3    | done    | /table, dialog "Mira Vale"                   |
| T1 Find an entity                 | phone   | off | 3    | done    | /table, dialog "Mira Vale"                   |
| T1 Find an entity                 | desktop | on  | 3    | done    | /table, dialog "Mira Vale"                   |
| T1 Find an entity                 | desktop | off | 3    | done    | /table, dialog "Mira Vale"                   |
| T2 Create an entity               | phone   | on  | 1    | done    | /table, dialog "What do you want to create?" |
| T2 Create an entity               | phone   | off | 1    | done    | /table, dialog "What do you want to create?" |
| T2 Create an entity               | desktop | on  | 1    | done    | /table, dialog "What do you want to create?" |
| T2 Create an entity               | desktop | off | 1    | done    | /table, dialog "What do you want to create?" |
| T3a Prepare content: generator    | phone   | on  | 2    | done    | /table, dialog "Generate"                    |
| T3a Prepare content: generator    | phone   | off | 2    | done    | /table, dialog "Generate"                    |
| T3a Prepare content: generator    | desktop | on  | 1    | done    | /table, dialog "Generate"                    |
| T3a Prepare content: generator    | desktop | off | 1    | done    | /table, dialog "Generate"                    |
| T3b Prepare content: random table | phone   | on  | 3    | done    | /tables                                      |
| T3b Prepare content: random table | phone   | off | 3    | done    | /tables                                      |
| T3b Prepare content: random table | desktop | on  | 2    | done    | /tables                                      |
| T3b Prepare content: random table | desktop | off | 2    | done    | /tables                                      |
| T4 Open a map or the VTT          | phone   | on  | 1    | done    | /map                                         |
| T4 Open a map or the VTT          | phone   | off | 1    | done    | /map                                         |
| T4 Open a map or the VTT          | desktop | on  | 1    | done    | /map                                         |
| T4 Open a map or the VTT          | desktop | off | 1    | done    | /map                                         |
| T5 Start or resume solo play      | phone   | on  | 1    | done    | /play                                        |
| T5 Start or resume solo play      | phone   | off | 1    | done    | /play                                        |
| T5 Start or resume solo play      | desktop | on  | 1    | done    | /play                                        |
| T5 Start or resume solo play      | desktop | off | 1    | done    | /play                                        |
| T6 Start or resume AI GM play     | phone   | on  | 2    | done    | /adventure                                   |
| T6 Start or resume AI GM play     | phone   | off | 2    | done    | /play                                        |
| T6 Start or resume AI GM play     | desktop | on  | 2    | done    | /adventure                                   |
| T6 Start or resume AI GM play     | desktop | off | 2    | done    | /play                                        |
| T7 Ask Cif for help               | phone   | on  | 2    | done    | /table                                       |
| T7 Ask Cif for help               | phone   | off | 2    | done    | /table                                       |
| T7 Ask Cif for help               | desktop | on  | 1    | done    | /table                                       |
| T7 Ask Cif for help               | desktop | off | 1    | done    | /table                                       |
| T8 Ask the Lore Oracle a question | phone   | on  | 1    | done    | /table                                       |
| T8 Ask the Lore Oracle a question | phone   | off | 1    | done    | /table                                       |
| T8 Ask the Lore Oracle a question | desktop | on  | 1    | done    | /table                                       |
| T8 Ask the Lore Oracle a question | desktop | off | 1    | done    | /table                                       |
| T9 Find Settings                  | phone   | on  | 2    | done    | /table                                       |
| T9 Find Settings                  | phone   | off | 2    | done    | /table                                       |
| T9 Find Settings                  | desktop | on  | 1    | done    | /table                                       |
| T9 Find Settings                  | desktop | off | 1    | done    | /table                                       |
| T10 Roll dice                     | phone   | on  | 2    | done    | /play                                        |
| T10 Roll dice                     | phone   | off | 2    | done    | /play                                        |
| T10 Roll dice                     | desktop | on  | 2    | done    | /play                                        |
| T10 Roll dice                     | desktop | off | 2    | done    | /play                                        |

### Taps changed from the baseline

| Task                         | Form              | Baseline | Now | Note                                          |
| ---------------------------- | ----------------- | -------- | --- | --------------------------------------------- |
| T2 Create an entity          | phone             | 2        | 1   |                                               |
| T5 Start or resume solo play | phone             | 2        | 1   |                                               |
| T6 Start or resume AI GM     | phone, AI on      | 3        | 2   |                                               |
| T7 Ask Cif for help          | phone, AI on      | 1        | 2   | Accepted (map decision 6), marked to revisit. |
| T10 Roll dice                | phone and desktop | 1        | 2   | Accepted (map decision 3).                    |

T3b (random table) did not complete at the baseline and now does: 3 taps on phone, 2 on desktop.
The remaining completed runs take the same number of taps as before.

The table keeps the taps the script made. With AI off, the last tap in phone T6 and T7 and desktop
T6 lands on the unavailable entry and changes nothing: the reason is already visible one tap
earlier (on Play for T6, in Utilities for T7).

## 3. Not covered

- Guest cases (published-world visitor, live-session player, shared-vault member) and a saved
  adventure are not part of these two scripts. Individual children have their own browser tests.
- Deep links and keyboard shortcuts were not re-tested as a whole. No page or server route file was
  added between the baseline commit (`f34a2b37d`) and the measured one.
- Whether each child has its before and after screenshots was not checked.
- No test on real touch hardware, and no two-device live session.
