# Villain's name reaches the right person: Mini-Spec

Issue: [#6231](https://github.com/eserlan/Codex-Cryptica/issues/6231). Follows #6224.

## 1. Specification (What & Why)

### Problem Statement

The situation stage names the villain, and the plan puts that name on the antagonist. Two slips by the model go unnoticed. If the reply leaves `villain` out, the antagonist has no fixed name. If the cast stage gives the villain's name to another person's slot, that person takes the name, while their role, place and opponent come from the wrong part of the plan. A GM then gets a villain who appears as an ally.

### Scope & Boundaries

- **In Scope**:
  - Report a missing or non-text `villain` in the situation stage, so the stage is retried.
  - Report a name the plan has fixed (the villain or a key person) when the cast puts it on another person's slot, so the stage is retried.
- **Out of Scope**:
  - Names of people who only hold an item. Code guesses their slot, and `withFixedNames` deliberately lets the cast place them elsewhere.
  - Repairing a misplaced name in code after the retry.
  - The one-pass route, which has no plan.
  - Judging whether an empty `villain` is right for the story.

### Acceptance Criteria

- [x] A situation without a `villain` field gets one soft problem that says what to write. So does one where it is `null`, a number, a list or an object.
- [x] A `villain` that is blank, over 60 characters or the players' party gets one soft problem, because the plan would silently drop it.
- [x] `villain: ""` or "none" gets no problem, because a flood, beast or machine has no name to give.
- [x] A named villain gets no problem.
- [x] A planned name on another slot gets a soft problem naming the person, the slot it is on and the slot it belongs on.
- [x] A planned name on its own slot passes, with or without a title ("Sheriff Orson Venn" for "Orson Venn").
- [x] A planned name that appears nowhere gets no problem, because `withFixedNames` already writes it onto its slot.
- [x] If the retry has the same fault, the draft is kept and the run stays on the staged route.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Files** (in `packages/generator-engine/src/` unless a full path is given):
  - `adventure/adventure-staged-checks.ts`: `checkSituation` adds the soft problem from `villainProblem`.
  - `adventure/adventure-plan-cast.ts`: `villainProblem` sits beside `personName`, so both use the same length limit. A small helper finds misplaced planned names, and `checkCastPeople` includes its results. The signature does not change.
  - `adventure/adventure-plan-cast.test.ts` and `adventure-staged.test.ts`: tests and fixtures. The shared `SITUATION` fixture has no `villain`.
  - Possibly fixtures in `adventure-consistency.test.ts`, `campaign-generator-service.test.ts` and `apps/web/src/lib/services/seo/generator-engine-modules.test.ts`, if they reach the staged route (Task 4).
- **Data Contracts & State Flow**:
  - Both checks return text in the existing `DraftCheck.soft` list. `askChecked` already retries on it, passes the text to the model and keeps the last usable draft.
  - `checkCastPeople` receives the raw cast, before `withFixedNames` changes any names, so it sees what the model wrote.
  - No schema, storage or migration change.

### Problem text

- `include "villain": the name of the person who leads the threat, or "" when no person leads it`
- `"villain" must be a name only, at most 60 characters, with no description`
- `"Orson Venn" is the antagonist and belongs on person slot p1, not p3; give p3 another name`

The role text comes from `PART_TEXT` for a key person and `ROLE_TEXT` for anyone else, as in `planPeopleText`.

### Key Technical Decisions & Tradeoffs

- **Soft, not hard.** A hard problem could discard the draft and end in the one-pass route, which the issue rules out. The cost is at most one extra call for that stage, and only when the fault occurs.
- **Check only names in the plan** (`plannedNames(plan)`), not every name in `names.people`. The plan's names carry a role; an item holder's slot is only a guess, so checking it would cause needless retries.
- **Check the person's own slot first, then look elsewhere.** With `sameName`, "Orson Venn's Riders" also matches "Orson Venn". Looking at the villain's own slot first means a correct cast that also has his riders passes this check.
- **No automatic swap.** Exchanging the two slots would fix the name but leave text written for the wrong role. Revisit if misplaced names still appear after the retry.

### Failure, Edge & Cancellation Paths

- **Expected path**: the villain is named and on the antagonist's slot. No problem is reported and no extra call is made.
- **Error path**: the fault is reported, the stage is retried once with the text above, and the draft is kept even if the fault remains.
- **Edge cases**:
  - Two planned names swapped: both are reported.
  - The person's own slot has no entry and the name is elsewhere: both problems are reported.
  - The name is on both slots: the existing shared-name problem covers it.
  - No plan: `checkCastPeople` does not run, as now.
- **Cancellation**: unchanged; `askChecked` passes an abort through.

---

## 3. Tasks & Execution Sequence (When)

One PR of four to seven code and test files. Start after #6236 merges, because it also changes `adventure-staged-checks.ts` and `adventure-staged.test.ts`.

- [x] **Task 1: Tests first, situation.** In `adventure-staged.test.ts`, cover `villain` missing, `null`, a number, a list, an object, empty and named.
- [x] **Task 2: Tests first, cast.** In `adventure-plan-cast.test.ts`, cover a planned name on the right slot, on the wrong slot, with a title, absent, swapped with another planned name, and beside a group named after the villain. Cover a key person as well as the villain, and an item holder who is left alone.
- [x] **Task 3: Core logic.** Add both checks.
- [x] **Task 4: Fixtures.** Add `villain: ""` to situation fixtures that lack the field, so tests that count calls do not see a new retry. Run the three possible fixture files named in section 2 as well. Do not loosen those assertions.
- [x] **Task 5: Retry behaviour.** Through the staged run, test each fault twice: once where the retry fixes it, and once where it does not and the staged draft is still returned. Assert that the retry message contains the problem text.
- [x] **Task 6: Local review.** Run `codex-review` on `git diff origin/staging...HEAD`, fix findings and record the stamp.
- [x] **Task 7: Verification gate.** Run the commands in section 4.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bun scripts/typecheck-changed.mjs
bun run fallow:audit
# codex-review (Sweeps 0–8) on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
