# [Feature / Fix Title] Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

<!-- 2-3 sentences explaining the user problem, bug, or product requirement in plain language. -->

### Scope & Boundaries

- **In Scope**:
  - <!-- Exact boundary item 1 -->
  - <!-- Exact boundary item 2 -->
- **Out of Scope**:
  - <!-- Deliberate omission 1 to prevent scope creep -->
  - <!-- Deliberate omission 2 -->

### Acceptance Criteria

- [ ] <!-- Criterion 1: Concrete, observable behaviour -->
- [ ] <!-- Criterion 2 -->
- [ ] <!-- Criterion 3 -->

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `path/to/file.ts`: <!-- Specific responsibility or changes -->
  - `path/to/Component`: <!-- UI changes -->
- **Data Contracts & State Flow**:
  - <!-- State management, stores, schema types -->
  - <!-- Persistence: database, local storage, or transient state -->
- **UI Conventions** (if frontend):
  - <!-- Design tokens, icon conventions, component patterns from the project overlay -->

### Key Technical Decisions & Tradeoffs

- <!-- Decision 1: Tradeoff chosen over alternatives -->
- <!-- Decision 2 -->

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: <!-- Happy path behaviour -->
- **Negative / Error Path**: <!-- Failure handling, invalid input, service down -->
- **Cancellation / Edge Case**: <!-- Aborted request, user cancellation, empty collection -->

---

## 3. Tasks & Execution Sequence (When)

<!-- PR Slice Plan (strongly recommended if >15-20 non-mechanical files, >~1,200 added lines, or crossing architectural layers like schema/engine + worker + UI/persistence): group tasks into sequential, independently mergeable PR Slices (e.g. PR 1: Pure Engine / Contract -> PR 2: Worker / Integration -> PR 3: Primary UI). -->

- [ ] **Task 1: Tests first** — Add failing tests covering the happy path and at least one negative/failure path.
- [ ] **Task 2: Core logic** — Implement the business logic, state changes or handlers.
- [ ] **Task 3: UI integration** — Wire into components following the project's UI conventions.
- [ ] **Task 4: Edge cases & polish** — Empty, loading and error states.
- [ ] **Task 5: Local review** — Run the project's review step on the branch diff and fix findings.
- [ ] **Task 6: Verification gate** — Run the commands in section 4.

---

## 4. Verification Gate

```bash
# Pre-PR size check (strong guidance: <= 15-20 non-mechanical files, <= ~1,200 added lines, 1 layer):
# git diff --shortstat <base>...HEAD
#
# Replace with the project's impacted-only commands (see the project overlay), e.g.:
# <test changed files>
# <lint changed files>
# <type-check affected workspace>
```
