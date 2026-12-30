---
name: mini-spec
description: Produce a fast, lightweight, all-in-one specification, architectural plan, and task checklist for focused features, bug fixes, or refactors without the full Spec Kit ceremony.
metadata:
  type: workflow
---

# Mini-Spec Skill (`mini-spec`)

Produce one consolidated **Spec + Plan + Tasks** document for focused features, bug fixes, refactors or design spikes, without the multi-file ceremony of full Spec Kit.

## When to Use

- **Use `mini-spec` when** the work is a focused feature slice, a UI addition, an isolated refactor, or a bug fix that fits cleanly in one PR (`<= 15–20` non-mechanical files) or 2–3 small sequential PR slices.
- **Use full Spec Kit (or the project's heavier process) when** the work is a large multi-package epic needing separate research notes, formal contracts, multi-phase milestones, or GitHub sub-issue decomposition.

---

## Workflow Steps

1. **Load project guardrails.** Before writing anything, read, if present:
   - the project's agent instructions (`AGENTS.md`, `CLAUDE.md`, `GEMINI.md`) and any constitution or style guide they point to;
   - the project overlay for this skill at `.skillagen/mini-spec.md` in the repository root.

   The overlay holds the project's mandatory guardrails (test rules, validation commands, review gates, UI conventions, language). Treat it as part of this skill. Where it conflicts with the generic guidance below, the overlay wins.

2. **Analyse the request and scope.** Clarify intent. State what is strictly in scope and set explicit out-of-scope boundaries to avoid scope creep.
3. **Read the template** at `template.md` in this skill's directory.
4. **Fill the three pillars:**
   - **Spec**: problem statement, explicit boundaries (in/out), measurable acceptance criteria.
   - **Plan & Tech**: affected files, data and state flow, UI conventions, technical decisions, and negative/cancellation paths.
   - **Tasks**: a test-first sequence of small tasks ending in the project's verification gate. Whenever the plan crosses architectural layers (`schema`/`engine` + `worker` + `UI`/persistence) or would exceed ~15–20 non-mechanical files or ~1,200 added lines (excluding lockfiles/fixtures), divide Section 3 upfront into sequential, independently mergeable **PR Slices** (`PR 1: Pure Engine / Contract` → `PR 2: Worker / Integration` → `PR 3: Primary UI`), keeping each slice focused. Replace the template's placeholder commands with the real ones from the overlay or project instructions.
5. **Write the file (always).** Never leave the mini-spec only in chat. Default location: `specs/<issue-or-feature-slug>/mini-spec.md` (create the directory if needed; use the path the user gives when they name one, or the overlay's location if it sets one). Reply with a link to the file and a one-line summary. Do not paste the whole document into chat unless asked.

---

## Generic Quality Guardrails

These apply unless the project overlay says otherwise.

1. **Test-first.** Every behavioural change includes tests covering the expected success path and at least one meaningful failure, cancellation or error path.
2. **Impacted-only validation.** Prefer the project's changed-files test, lint and type-check commands over full-repository runs.
3. **Review before PR.** Include a local review step before pushing or opening a PR, using the project's review skill if it has one.
4. **Follow the project's architecture.** Reuse existing packages, stores and patterns; name the convention you are following in the plan.
5. **Bounded files.** Avoid growing files past ~500 lines; plan a decomposition when a file is near that.
6. **Plain prose.** Keep the document clear and direct, without marketing language.
7. **PR size check & slicing guidance (`<= 15–20` files, `<= ~1,200` added lines, 1 layer).** Aim to keep each non-mechanical PR within roughly 15–20 files, ~1,200 added lines (excluding lockfiles/fixtures), and a single architectural layer. Run `git diff --shortstat <base>...HEAD` before opening a PR: this is strong guidance rather than a hard block — prefer splitting multi-layer work into sequential PR slices, or include a brief justification in the PR description when keeping it together is genuinely cleaner.

---

## Project Overlay Format

A consuming repository adds `.skillagen/mini-spec.md` with its own rules, for example:

```markdown
# mini-spec overlay

## Guardrails

- Tests: unit tests for success and one failure path (constitution II).
- Validation: `bun run test:changed`, `bun run lint:changed`, scoped type-check.
- Review: run `codex-review` on `git diff origin/staging...HEAD` before any PR.
- UI: Svelte 5 Runes, Tailwind semantic tokens, Iconify icon classes.
- Language: British English.

## Verification Gate

    bun run test:changed
    bun run lint:changed
```

Keep the overlay outside the synced skill directory so updating the skill never overwrites it.
