# CIF 1.1: GM-only lore and visibility Mini-Spec

Issue: [#6679](https://github.com/eserlan/Codex-Cryptica/issues/6679). Artwork is separate: [#6680](https://github.com/eserlan/Codex-Cryptica/issues/6680).

## 1. Specification (What & Why)

### Problem Statement

A published companion needs public text, GM secrets, hidden entries and hidden links in one file. CIF 1.0 can't express that, so authors split secrets into ordinary notes. The app already has the right native fields; the file format and importer don't reach them.

### What the code does today (checked on `4c49d06a2` and later)

1. **Private fields in a 1.0 file are dropped without a word.** A probe file with `gmOnlyLore`, `visibility: "hidden"` and a hidden relationship was accepted, gave no warning, and produced a visible entry and a visible link. The published JSON Schema forbids those fields, but the app's zod schema ignores them.
2. **The CIF body already lands in GM Notes.** `content.body` maps to native `lore`, which player exports and live sessions remove. Only `summary` is public. So 1.0 has no place for long public text.
3. **A 1.0 update replaces GM Notes.** The `cif` update policy writes `lore` and `content` every time. An absent `summary` clears the public text.
4. **The GM's own Player View misses native hiding.** `isEntityVisible` reads labels and the vault default, not `visibility`. An entry with `visibility: "hidden"` is kept from guests and exports (`isPlayerSafeEntity`), but still shows in the GM's Player View, search and pickers. This is an existing bug that also affects entries hidden through MCP.
5. There is no CIF exporter, so "preserve in CIF exports" needs no work.

### Scope & Boundaries

- **In Scope**:
  - CIF 1.1 with `gmOnlyLore` on entities and `visibility` on entities and relationships.
  - Import, review and native saving of those fields, with safe re-imports.
  - The two safety fixes above (1 and 4), first and on their own.
  - Schema, guide, prompt, Help and a small original fixture.
- **Out of Scope**:
  - Images, maps and attachment visibility (#6680).
  - A CIF exporter, encryption, or any new privacy model.
  - Rewriting entries already imported from 1.0.

### Contract

| CIF 1.1 field             | Values                         | Native field               | When absent                      |
| ------------------------- | ------------------------------ | -------------------------- | -------------------------------- |
| `entity.summary`          | string                         | `content`, before the body | nothing added                    |
| `entity.content`          | `{ format: "markdown", body }` | `content` (public)         | required, as in 1.0              |
| `entity.gmOnlyLore`       | `{ format: "markdown", body }` | `lore` (GM Notes)          | new: none; update: keep          |
| `entity.visibility`       | `"visible"` or `"hidden"`      | `visibility`               | new: vault default; update: keep |
| `relationship.visibility` | `"visible"` or `"hidden"`      | connection `hidden`        | new: shown; update: keep         |

- **The body changes meaning by version.** In 1.0 it stays in GM Notes, exactly as now. In 1.1 it is public.
- An empty `gmOnlyLore.body` means "clear the GM Notes". Absent means "leave them".
- `visibility` is not inherited from a parent. A visible child of a hidden parent gets a review warning.
- Labels stay independent. A `hidden` label still hides an entry marked `visible`, and the review says so.
- 1.1 rejects unknown fields and values. 1.0 rejects files that carry `gmOnlyLore`, `visibility` or `hidden` on an entity or relationship. PR 3 changes that message to suggest 1.1, once the app accepts it. Other unknown 1.0 fields are treated as now.

### Acceptance Criteria

- [ ] Fresh CIF 1.0 imports give the same result as before.
- [ ] A 1.0 file with private fields is refused with a clear message, and nothing is saved.
- [ ] The fixture (visible character with GM lore, hidden encounter and site, hidden link between visible entries) lands in the exact native fields with its hierarchy and identity.
- [ ] No secret text, title or link appears in Player View, search, graph, guest export, or live-session payloads. The GM sees all of it.
- [ ] Skip, Update, Create and cancel cause no duplicates, lost secrets or silent reveals.
- [ ] Update can't reveal an entry or link, or replace or clear GM Notes, until that change is confirmed. This includes updating from a 1.0 file.
- [ ] Hidden entries and links are saved hidden from their first write, never visible and then hidden.
- [ ] The zod and JSON Schemas agree on valid and invalid 1.1 files.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- `packages/schema/src/visibility.ts`: `isEntityVisible` treats native `hidden` and `gm-only` as hidden in shared mode, before the label checks.
- `packages/importer/src/cif/package.ts`, `parse.ts`: separate 1.0 and 1.1 manifest schemas, chosen by `version`.
- `packages/importer/src/cif/validate.ts`, `normalize.ts`: cross-record warnings and the version-aware mapping. Both legs of an undirected link carry the same visibility.
- `packages/importer/src/cc/package.ts`, `ports.ts`, `mapping.ts`, `session.ts`: optional `visibility` on drafts, entities and connections, plus the confirmed privacy changes on a session.
- `packages/importer/src/cc/engine.ts` (645 lines): move the CIF update policy to its own file before adding rules.
- `apps/web/src/lib/features/importer/web-vault-writer.ts`: write `visibility`; pass `{ hidden }` to `addConnection`; use `setConnectionHidden` for a confirmed change.
- `apps/web/src/lib/features/importer/CCImportReview.svelte`: hidden and GM Notes markers, and the confirmations.
- `schemas/cif/1.1/`, its static copy, the `/cif-import` guide and prompt, `importing.md`, `archive-import.ts`.

**Callers to test, outside the edited packages**: every `isEntityVisible` consumer in `apps/web` and `packages/ai-engine` (search, mentions, Zen, detail, guest chat, graph focus, context retrieval); Thread Weaver, Kanka, Chronica, Scabard and Vault Files, which share the engine.

**Persistence**: existing optional native fields only. No migration.

### Key Technical Decisions & Tradeoffs

- **Version 1.1, not optional fields in 1.0.** Older app versions refuse 1.1 as unsupported. If the fields were added to 1.0, older versions would import secrets as visible.
- **Public body in 1.1** (approved). The alternative, keeping the body in GM Notes, would leave long public text without a home and make `gmOnlyLore` redundant.
- **1.1 stays switched off until the review can confirm privacy changes.** No merged step may accept a secret it can't protect.
- **Confirm each privacy change.** Choosing Update is not consent to reveal. Without confirmation the rest of the update goes ahead and the private field is left alone.
- **Package delivery is not secrecy.** Anyone with the file can read it. The guide says so.

### Failure, Edge & Cancellation Paths

- **Expected**: import, review with markers, confirm, saved natively.
- **Error**: unknown value, unknown 1.1 field, private field in 1.0, or unsupported version stops before the review. Messages name the record key and field, never the secret text.
- **Cancellation**: leaving the review writes nothing.
- **Edge**: a link already present but with different visibility is a change to review, not a duplicate. An entry first imported from 1.0 keeps its old body in GM Notes when updated from 1.1.

---

## 3. Tasks & Execution Sequence (When)

Tests come first in each slice.

- [x] **PR 1: Safety fixes.** Refuse private fields in 1.0; make Player View respect native hiding. Useful without the rest.
- [x] **PR 2: Contract and engine.** 1.1 schemas, validation, mapping, drafts, update policy and writer. 1.1 files are still refused by the app.
- [x] **PR 3: Review and switch on.** Markers and confirmations, then accept 1.1. Includes a cross-layer test: real file, real writer, guest export and live-session payload, searched for planted secrets.
  - The import button committed CIF sessions with the general engine since #6527, so the CIF update rules only shaped the preview. The commit now uses the engine for the session's source.
  - One `cif` update policy, always guarded.
  - A family link (from a label such as "Mother of") is matched as the same link, and both sides are hidden together.
  - `visible` doesn't override a vault that hides entries by default; the review says so.
  - Skip leaves the entry's links and parent alone, for every importer. Before, a skipped entry could gain links and be moved under another parent.
- [x] **PR 4: Public material.** Published schema, guide, prompt, examples and Help.
  - The guide's prompt now writes 1.1. It treats unclear GM knowledge as secret.
  - 1.1 is fixed once published, because the app refuses fields it doesn't know. The artwork work (#6680) needs its own version number.
- [ ] Each PR: `codex-review` on `git diff origin/staging...HEAD`, then `bun scripts/codex-review-stamp.mjs`.

---

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web
bun run fallow:audit
bun scripts/discovery-audit.mjs # PR 4
```

Plus the `isEntityVisible` consumer tests and the other importers' tests listed in Section 2.
