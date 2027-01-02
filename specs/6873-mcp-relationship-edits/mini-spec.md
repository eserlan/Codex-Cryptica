# MCP: Update and Remove Existing Relationships (#6873) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

A chat app connected over MCP can create a relationship but cannot correct or remove one, so a wrong label or a stale link needs manual work in the app. Links have no identity today: they are plain items in the source entry's `connections`, and two links can join the same pair of entries. An edit therefore needs a way to name exactly one link, and a way to refuse when that link has changed since it was read.

### Scope & Boundaries

- **In Scope**:
  - `edgeId` and `revision` on every relationship in `get_entity`, from either end of the link.
  - `update_relationship`: change `relation`, `label` (`null` clears it) and `hidden` of one link.
  - `delete_relationship`: remove one link.
  - The same behaviour for the open vault, an authorised vault that is not open, and the stored queue used while no tab is open.
- **Out of Scope**:
  - Reversing a link or changing its endpoints. That writes two entries, so it belongs with the atomic changesets in #6875. Delete and create covers it until then.
  - Containment ("is inside"). It gets no `edgeId`; `move_entity` stays the only way to change it.
  - `edgeId` in `get_subgraph`, which merges parallel links that share a type. Follow-up if needed.
  - Setting `relation` to a family type (`parent_of` and so on), as `create_relationship` also refuses. Existing family links can be relabelled, hidden or deleted.
  - Storing IDs in the vault. No Markdown, IndexedDB, OPFS or sync format changes.

### Acceptance Criteria

- [ ] The same link has the same `edgeId` and `revision` when read from its source or its target.
- [ ] Updating a label or visibility changes that link only. Parallel links, links in the other direction, containment, and fields the tool does not expose (`strength`, `gmOnly`) are kept.
- [ ] Deleting one of several parallel links, including exact duplicates, removes one link.
- [ ] A stale revision, an unknown edge, and a link deleted meanwhile are refused with a reason, and nothing is written.
- [ ] Repeating a request with the same `requestId` returns the first outcome. Repeating a delete with a new `requestId` never removes a duplicate of the deleted link.
- [ ] An update that would copy another link of the same pair is refused (`duplicate_relationship`).
- [ ] `hidden: false` on a link marked GM-only is refused (`gm_only`), so chat can never reveal it.
- [ ] Links to entries hidden from players can be edited by an authorised GM session and stay hidden.
- [ ] Read-only and wrong-vault requests are refused before anything is read for the edit.
- [ ] `audit_vault` and `analyze_graph` reflect the change afterwards.
- [ ] Contracts, limits and errors are documented. Evidence from a real client on staging is recorded on the issue.

---

## 2. Technical Plan (How & Where)

### Key Technical Decisions & Tradeoffs

- **Derived edge IDs, not stored ones.** `edgeId` is `e_` and 16 hex digits of SHA-256 over `[sourceId, targetId, type, label, ordinal]`, where `ordinal` counts links with the same endpoints, type and label. Stored IDs would survive a relabel, but need a new field in Markdown frontmatter, sync and every writer. The cost is that changing `relation` or `label` changes the ID, so an update returns the new `edgeId` and `revision`.
- **A revision per link.** 16 hex digits over the same fields plus `hidden`, `gmOnly` and the number of identical links. An edit to the entry's text or another link does not make it stale. Counting identical links means a repeated delete cannot hit the next duplicate, which takes over the ordinal.
- **The encoding is injective.** Fields are hashed as a JSON array, so no choice of label can imitate another link.
- **GM-only links stay drawn.** `hidden` takes a link off the GM's graph too, while `gmOnly` only keeps it from players. `hidden: true` on a GM-only link therefore changes nothing.
- **Explicit direction.** Both tools take `sourceId` and `targetId` as well as `edgeId`. For a connection with `direction: "from"` in `get_entity`, the other entry is the source.
- **Reply size.** The two fields add about 70 characters per link. The 20,000-character cap on connections stays, so an entry with very many links lists fewer and reports the rest in `connectionsOmitted`. A link left out can often be read from its other end, but not when that entry has too many links as well. Such a link cannot be edited from chat until connections can be paged or filtered, which PR 3 must settle.
- **One implementation of the link list.** `answer.ts` and `entity-revision.ts` each built the bounded list. They now share one, so the size estimate cannot drift from the reply.

### Architecture & Touchpoints

- `packages/schema/src/chat-bridge-relationships.ts`: tool definitions and the strict parser, used by the relay and the app.
- `packages/chat-bridge-engine/src/edges.ts`: edge references, `edgeId` and `revision`.
- `packages/chat-bridge-engine/src/relationship-edits.ts`: `planRelationshipEdit` (pure; used by every write path) and `RelationshipEdits` (queue and receipts).
- `packages/chat-bridge-engine/src/queued-writes.ts`: the queue taken out of `Creations`, now shared.
- `packages/chat-bridge-engine/src/{entries,answer,entity-revision,connection,scope,types}.ts`: reads and dispatch.
- PR 2: `changes.ts`, `skipped-changes.ts`, `change-receipts.ts`, `outdated-app.ts`, `capabilities.ts`; `apps/web` writers in `chat-bridge-relationship-write.ts` and `chat-bridge-vault-relationships.ts`, the queue in `chat-bridge-changes.svelte.ts`, and the wording in `ChatBridgeChanges.svelte` and `ChatBridgePending.svelte`.
- PR 3: `apps/workers/mcp-relay` tools, grants and docs, plus in-app Help.

**Persistence**: PR 2 adds one kind to the stored-change queue. An app version that does not know the commands answers `app_outdated`, because they join `KNOWN_COMMANDS` only in PR 2.

A stored change keeps every link from the source to the target, before and after. The waiting view swaps one list for the other, and only while the vault still holds the first. If the page closed between saving and recording, the vault already holds the second, so the change counts as saved and is not repeated. Anything else is a conflict for the user, whose version stays.

The app advertises `edit_relationships`, so that the relay in PR 3 can tell which apps have this. Deleting a link in the open vault sends `CONNECTION_REMOVED`, as the app does itself, so that the link is not suggested again.

**Consumers outside the package**: `connectionsOf` is asserted in `apps/web` (`chat-bridge-inactive-source.contract.test.ts`, `chat-bridge.test.ts`, `chat-answers.contract.test.ts`, `chat-bridge-publishing-labels.contract.test.ts`, `chat-bridge-truncated-revision.contract.test.ts`) and in `apps/workers/mcp-relay` (`worker.test.js`, `alias-continuity.acceptance.test.js`, `publishing-vault.acceptance.test.js`). Run these explicitly.

### Failure, Edge & Cancellation Paths

| Case                                          | Status        | `reason`                 |
| --------------------------------------------- | ------------- | ------------------------ |
| No link has that `edgeId`                     | `conflict`    | `missing_relationship`   |
| The link changed since it was read            | `conflict`    | `stale_revision`         |
| The result equals another link of the pair    | `conflict`    | `duplicate_relationship` |
| `hidden: false` on a GM-only link             | `invalid`     | `gm_only`                |
| The source entry does not exist               | `invalid`     | `missing_entity`         |
| The entry is open in an editor                | `editing`     |                          |
| Share ended, vault switched, read-only grant  | `unavailable` |                          |
| The save may or may not have reached the disk | `unknown`     |                          |

Hashing is asynchronous, so a writer checks the grant, the vault and the live `connections` again after planning and before saving.

---

## 3. Tasks & Execution Sequence (When)

### PR 1: Engine contract

- [x] Failing tests for edge identity, planning, the queue and dispatch, including duplicates, stale revisions and a share that ends midway.
- [x] Schema parser, `edges.ts`, `relationship-edits.ts`, shared queue.
- [x] `edgeId` and `revision` in `get_entity`; dispatch for the open vault and scoped vaults.

### PR 2: App persistence and the stored queue

- [x] Writers for the open vault and a vault that is not open, both through `planRelationshipEdit`. Each request to a vault that is not open has its own queue, so the writer holds the vault lock from read to save.
- [x] Stored-change kind, its wording in Settings, and recovery after a crash between saving and recording the outcome.
- [x] Contract test: open, not open and stored paths give the same result, and the graph audit reflects it.

### PR 3: Relay tools and documentation

- [x] `list_relationships`: pages through every link of an entry, or only those to one other entry. A read, so also for read-only grants.
- [x] Register both tools for read-write grants only; argument validation; outdated-app reply.
- [x] README, in-app Help, consent wording, smoke test.
- [ ] Staging evidence from a real client, after the deploy.

Each PR: gate below, then the independent `codex-review` (sweeps 0–8) and its receipt.

---

## 4. Verification Gate

```bash
bun run pr:gate --base origin/staging
# Consumers that changed-file selection does not pick up: the apps/web and mcp-relay tests listed in section 2
bun scripts/codex-review-stamp.mjs --check
```
