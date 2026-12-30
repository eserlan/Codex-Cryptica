# MCP: Keep Stored Writes Until They Are Saved Mini-Spec

**Issue**: [#6746](https://github.com/eserlan/Codex-Cryptica/issues/6746) (related: [#6559](https://github.com/eserlan/Codex-Cryptica/issues/6559), [#6563](https://github.com/eserlan/Codex-Cryptica/issues/6563), [#6566](https://github.com/eserlan/Codex-Cryptica/issues/6566), [#6622](https://github.com/eserlan/Codex-Cryptica/issues/6622))
**Status**: Slices 1, 2 and 3a implemented (3a is reliable saving; 3b is outcome records and diagnostics). Decisions 1 and 2 in section 5 accepted as recommended
**Code read at**: `6e9425ba4` (`origin/staging`, 30 December 2026)

---

## 1. Specification (What & Why)

### Problem Statement

When Codex Cryptica is in the background, the service worker puts a chat app's change in a queue on the device and answers `stored`. The page is meant to save the queue later. On 30 December 2026, two batches answered `stored` were not in the vault afterwards.

The main defect is confirmed. When the page works through the queue, it checks that the connection that made each change is still allowed to write. If not, it **deletes the change without telling anyone**. Disconnecting, pairing again, an expired connection and turning AI off all lead there. Which path caused each incident is not proven.

### Findings (Grounded in Repo)

"Run" means that a throwaway test showed it, using the real `handleChatPush`, grant store and `ChatBridgeChanges` on a fake IndexedDB. The test has been removed. "Read" means that it follows from the code but was not run.

Paths are shortened: `changes store` is `apps/web/src/lib/stores/chat-bridge-changes.svelte.ts`, `bridge store` is `apps/web/src/lib/stores/chat-bridge.svelte.ts`, `worker` is `apps/web/src/lib/service-worker/chat-answers.ts`, and `engine` is `packages/chat-bridge-engine/src`.

| #   | Hypothesis                                                | Verdict                                                                                           | Evidence                                                                                                                                                                                                                                                                                                                                                                                          |
| --- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| H1  | Queue cleared on disconnect or pairing again              | **Confirmed** (run)                                                                               | A disconnect revokes the connection (bridge store 1262-1271). A new share starts saving at once (1207). A failed check deletes the change, with no notice and no entry in the list (changes store 339-342; also 196-199 and 271-274). Run: 20 `stored`, disconnect, open page: 0 written, 0 left, 0 listed, 0 notices. Control without the disconnect: 20 written, 1 notice.                      |
| H2a | Queue bound to a grant that no longer matches             | **Confirmed** (run)                                                                               | A share from before the grant registry (#6700) is migrated as read-only, because `toLegacyShareFromBackground` leaves out `canWrite` (`chat-bridge-grants.svelte.ts` 124-140; `engine/grants.ts` 159-160). Run: 20 `stored`, migration gives scope `read`, open page: all 20 deleted silently.                                                                                                    |
| H2b | Queue bound to another vault ID                           | **Confirmed** (run for another open vault, read for restore)                                      | The queue has one row per vault ID. A cloud restore always makes a new vault with a new ID (`app/init/cloud-backup-restore.ts` 52, `stores/cloud-backup-restore.ts` 145). The queue stays, safe but unseen, under the old ID. Run: with vault B open, A's 20 changes remain and nothing is shown.                                                                                                 |
| H3  | Saving the queue never starts, or is interrupted          | Gaps **confirmed** (read). Their part in the incidents is **unproven**                            | If another tab holds the lock, there is no retry (changes store 81-86). One change that has to wait stops all the later ones (345). At boot, the listener starts only if the queue is not empty (`app-init.ts` 92-104), so a tab without a share misses later additions. No pending count is shown anywhere.                                                                                      |
| H4  | Changes held back by a silent `problem`                   | Not silent, so **ruled out** as described. Easy to miss                                           | A clash gives an error notice (changes store 380-384) and an entry in Settings, AI (`ChatBridgeChanges.svelte`). That list disappears when AI is turned off (`ChatBridgeSettings.svelte` 67-69, 200-212).                                                                                                                                                                                         |
| H5  | Saved, then overwritten by a cloud load                   | **Unproven**; no path found                                                                       | A cloud pull is a three-way merge into the open vault, and a saved change counts as a local edit (`cloud-backup-pulls.ts` 436-485). Restore uses a new vault. No cloud code looks at the queue.                                                                                                                                                                                                   |
| H6  | Stale read model in the service worker                    | Stale storage **ruled out**. Different meanings of a read are **confirmed** (read)                | The worker shows the vault with the queue on top (`engine/changes.ts` 203-215, `engine/background.ts` 308-326). The page shows only saved text (bridge store 260-316). Neither says so. The same question therefore gets a different answer when the page wakes up.                                                                                                                               |
| H7  | UI not refreshed after saving the queue                   | **Ruled out** for the tab that saves. **Unproven** for other open tabs                            | Changes go through `vault.updateEntity`, which updates the live state (`entity-write-mutations.ts` 144-153).                                                                                                                                                                                                                                                                                      |
| H8  | Actual loss                                               | **Confirmed** through H1 and H2a (run)                                                            | `stored` itself is honest: the worker waits for the IndexedDB transaction (worker 474-485). The loss comes later.                                                                                                                                                                                                                                                                                 |
| H9  | `saved` although the disk write failed (found on the way) | **Confirmed** (the save layer was run, the callers were read). No sign that it caused an incident | `scheduleSave` resolves whatever happens (`entity-persistence.ts` 183-185, 200-205), so `updateEntity` returns `true` (`entity-write-mutations.ts` 155-176). The page answers `saved`, or removes the change from the queue (`chat-bridge-write.ts` 107, 133, 264; `chat-bridge-create.ts` 121). Run: a disk write that throws gives a resolved promise. New entries do report a failure (85-92). |

Also found:

- **Turning AI off** deletes the queue in the same way at the next save (changes store 309; run).
- **Deleting a vault** leaves its queue behind, GM-only text included (`chat-bridge-background.ts` 251-297; run).
- **Replaying old changes after a newer edit is already safe.** Run: 20 old label changes met entries that had been repaired by hand. Ten had the wanted labels and were ticked off. Ten had a further label and became conflicts. Nothing was overwritten.
- **Request IDs are only known while a change waits** (`engine/changes.ts` 572-587). Afterwards a repeat is judged as new. It normally answers `conflict`, because its revision is old.

#### Where it came from

#6701 (`061cfbd39`, PR #6707) added the check and all three silent deletions. It reached `staging` at 12:23 UTC on 30 December and was promoted to `main` at 12:40 UTC. **Production has the defect too.** Before that, the queue was meant to outlive the share; a comment still says so (`app-init.ts` 91). The test "drops queued writes without applying…" (`chat-bridge-changes.contract.test.ts` 639-767) requires the deletion, so slice 1 must change it.

#6700 added the read-only migration. None of #6699, #6702, #6703, #6645 and #6714 fixes the loss. #6714 allows one connection at a time, so connecting elsewhere also ends the old one and can trigger H1.

#### What fits each incident

| Incident                                                                       | Best fit                                                                                                                                                                                                                                                                                                 | Still unproven                                                                                                                                                                                                |
| ------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1. New text visible through MCP, old text after a cloud load and pairing again | H6 explains why MCP showed the new text while the UI did not. Then either H1 (pairing again deleted the queue) or H2b (the cloud load opened a new vault, and the queue stayed under the old one).                                                                                                       | Whether "cloud load" was a restore into a new vault or a pull into the same one, and so whether the changes are lost or still under the old vault.                                                            |
| 2. 20 of 22 label changes stored, never visible                                | The worker stored 20. The page woke, and answered the last two itself. The 20 were then deleted (H1 or H2a), or still wait (H2b or H3). H2a fits a connection made before #6700 and a page that was reloaded in between. Conflicts (H4) are less likely, as 20 of them would have given an error notice. | Which of these happened. The `chat-bridge-changes:<vaultId>` and `chat-bridge-grants` rows on the affected device may still tell. Only the maintainer should look, as those rows contain vault text and keys. |

#### The staging address in the production UI

One build serves both sites, and the relay is chosen in the browser (`config/chat-bridge.ts` 10-15). The staging relay is chosen if the host name or path contains `staging` (`config/index.ts` 37-52), or if a build variable says so. No code path was found that gives the staging relay on `codexcryptica.com` with an ordinary path. The likeliest reading is that the staging site was open, which is **unproven**. Slice 3 shows the environment in the UI, which settles it next time.

### Scope & Boundaries

- **In Scope**:
  - Never remove a waiting change unless it is safely saved, discarded by the user, or belongs to a vault that the user deletes.
  - Show changes from an ended connection in the existing list, where the user can add, copy or discard them.
  - Report `saved` only after the write to the device succeeded.
  - Save the queue reliably, show how much waits, and keep a short record of outcomes by request ID.
  - Point out waiting changes before a cloud restore, attach, rollback, vault switch or vault deletion.
- **Out of Scope**:
  - Moving waiting changes to another vault, also to a restored copy of the same one.
  - Recovering changes that are already deleted. There is no copy of them.
  - Uploading the queue to the cloud, or syncing it between devices.
  - Alias tools (#6747, #6749, #6750). The design leaves room for another kind of change, but does not build it.
  - Turning on multi-vault access.

### Acceptance Criteria

The issue's eight criteria, in its order:

| Issue criterion                                                          | Where                                                                                                                                                                                            |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1. `stored` is durable, recoverable and bound to its vault               | Slice 1. Slice 2 for an honest `saved`                                                                                                                                                           |
| 2. Waiting changes survive, or appear as recoverable conflicts           | Slices 1 and 3                                                                                                                                                                                   |
| 3. Cloud load and vault switch notice waiting changes                    | Slice 4                                                                                                                                                                                          |
| 4. Status by request ID, pending count, local save apart from cloud sync | Slice 3 in the UI. **Deferred to slice 5** for the chat app, as it needs a new tool                                                                                                              |
| 5. The same meaning for reads, search and UI                             | Slice 3: the page saves the queue before it answers. **Deferred to slice 5**: marking waiting text in replies, as that changes what scanned tools return                                         |
| 6. Safe replays, unrelated labels and GM-only visibility kept            | Works today for changes that still wait; tests in slice 1. Slice 3 for repeats after saving                                                                                                      |
| 7. Diagnostics, and the staging address                                  | Slice 3                                                                                                                                                                                          |
| 8. Regression tests                                                      | 22-change batch and reconnect: slice 1. Cloud reload and vault switch: slice 4. Real client, local save and cloud round trip: manual run on `staging` after slice 4, as ChatGPT cannot run in CI |

Testable results:

- [ ] After 20 `stored` and 2 `saved` label changes, opening the page saves all 20, and all 22 are visible in the UI and through MCP.
- [ ] The same batch with a disconnect, a new pairing, an expired or read-only grant, a damaged registry or AI turned off before the page opens: nothing is saved by itself, nothing is deleted, and all 20 are listed.
- [ ] **Add to vault** on a listed change follows the ordinary revision checks. A newer edit by the user is kept, and the change becomes a conflict.
- [ ] A change is never applied to a vault other than its own.
- [ ] A failed disk write never answers `saved` and never removes a change from the queue. This also holds on the next attempt.
- [ ] One change that has to wait does not hold up unrelated ones.
- [ ] The UI shows how many changes wait, also for other vaults on this device, and says separately whether the cloud backup is up to date.
- [ ] Restore, attach, rollback, switch and delete say when changes wait. Cancel changes nothing.
- [ ] Notices, logs and outcome records contain no vault text, keys or tokens. The list marks GM-only text as such, and is not shown to guests.

---

## 2. Technical Plan (How & Where)

### Behaviour by Event

| Event                                 | Behaviour                                                                                                          |
| ------------------------------------- | ------------------------------------------------------------------------------------------------------------------ |
| Page opens or wakes, connection valid | Saves the queue in order, with revision checks, as today.                                                          |
| Pair again                            | Changes from the old connection are held for the user. The new connection does not approve them.                   |
| Disconnect, revoke, expiry, AI off    | The same. Nothing is saved by itself after permission ends.                                                        |
| Vault switch                          | The queue stays with its vault. The UI says how much waits there. Saving resumes when that vault is open.          |
| Cloud pull                            | Saves the queue first. What cannot be saved yet stays, and is checked against the merged entry later.              |
| Cloud restore                         | Asks first. The new vault does not get the changes. They stay with the original vault.                             |
| Vault deletion                        | The confirmation gives the number of waiting changes. The queue and its outcome record are deleted with the vault. |
| Queue full (100, held ones included)  | A new change is refused with `unavailable`, as today. Nothing old is pushed out.                                   |
| Old change after a newer edit         | Ticked off if the entry already has the result, else a conflict. Never overwritten without the user's choice.      |

### Architecture & Touchpoints

- **Held changes** (slice 1). A failed check sets `problem: "ended"` in place of deleting the change. `problem` is already a free string that keeps a change out of the saving loop and out of the worker's view of the vault, so no format change is needed. A change whose own `vaultId` differs from its row gets `problem: "other-vault"`, and offers only Copy and Discard.
- **Image requests** (slice 1). A waiting image request of an ended connection is still removed: it has no vault content, and cannot be completed without the connection.
- **Adding a held change** (slice 1). `add(changes)` runs under the existing lock, in queue order, through the existing `saveChange`. It skips the grant check because the user has just approved the change, but keeps the check on the open vault and on revisions. It works in one go and stores no "approved" mark, so nothing can be saved later on an old approval. `useTheirs` and `tryAgain` must not delete either: they too are clicks by the user, and follow the same rule.
- **Grant check** (slice 1). Moves from the changes store, which is over 500 lines, to `chat-bridge-change-check.ts`.
- **Legacy migration** (slice 1). Copies `canWrite` from the stored share. A share without the field stays read-only.
- **Honest saves** (slice 2). `scheduleSave` stays as it is, because the whole app uses it. A new `confirmSaved(id, vaultId)` in `entity-persistence.ts` writes the entry as it is now through the existing `persistImmediately`, and tells whether that reached the disk. The chat writers call it after `updateEntity`, at the cost of one more small write per change.
  - It is bound to the vault that was open when the change began, and is false for a guest, without a folder, or while saving is suspended.
  - After a failed write, the new text is already in memory. The next attempt then sees the wanted result and would tick the change off. That shortcut must confirm the entry too.
  - For a change made live, the page answers `unknown`.
- **Reliable saving** (slice 3). Retry when another tab has the lock. When a change has to wait, skip only later changes that touch the same entries. A pure `touchedIds(change)` in the engine lists these: the entry, both ends of a link, and old and new parents. The listener always runs on a device that has a share.
- **Save before answering** (slice 3). If changes wait for the open vault, the page saves them before it answers a read or write, for at most 2 seconds. This gives the chat app one consistent view and the right order.
- **Outcome records** (slice 3). See below.
- **Check before replacing** (slice 4). One helper, `pendingChangesGate`, is used by restore, attach, rollback, switch and delete.

### Data Contracts & State Flow

- `StoredChange` keeps its shape. Only two new values for `problem`.
- **New in slice 3**: an `appSettings` row `chat-bridge-receipts:<vaultId>`, with at most 200 records of up to 30 days: `{ requestId, payloadHash, kind, outcome, at }`. `outcome` is `applied`, `discarded` or `failed`. Waiting and conflicted come from the queue itself. No titles, text, keys or connection IDs. It is written in the same transaction that removes the change from the queue.
- A repeat with the same request ID and `payloadHash` answers `saved` without writing again. The same ID with another payload answers `conflict`.
- **No migration.** No new table, no Dexie version change, no change to vault files. Older code ignores the new row, and treats a held change as a conflict. The rows are local, and not part of backups or exports.
- **A later alias kind** must be added in the engine's `withChanges`, `planCommand`, `CANONICAL_PAYLOADS` and `touchedIds`, in the worker's `DONE`, and in the store's `saveChange` and the list. Holding, records and counts must not depend on the kind.

### UI Conventions

- Reuse `ChatBridgeChanges.svelte`. For held changes: "The connection that made this change may no longer change this vault, so it was not added." (this also covers AI off and read-only) with **Add to vault**, **Copy text** and **Discard**, plus **Add all** above two or more.
- Show the list to anyone but guests, also when AI is off. It is the user's own data, and adding it calls no AI.
- Tailwind semantic tokens, Iconify classes, 44 px targets, `role="status"` for results. Update `connect-chatgpt.md` in Help (Constitution VII).

### Key Technical Decisions & Tradeoffs

- **Hold, not save, after permission ends.** Saving by itself would restore the behaviour before #6701, but would write to the vault after the user said stop. Deleting breaks the promise that `stored` makes. Holding keeps both.
- **No transfer to a restored vault.** Same names and IDs do not prove that it is the same vault at the same point. Copy text covers the need.
- **No change to the relay for the fix.** No relay code touches the queue on the device, so slices 1 to 4 need only the web app and the service worker.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: the queue is saved in order, one notice gives the count, and the records say `applied`.
- **Negative / Error Path**: ended permission holds the change; a failed write keeps it and tries again; a damaged registry holds it and does not grant anything.
- **Cancellation / Edge Case**: if the vault changes during **Add all**, it stops, and the rest stays held. If the page closes between save and removal, the next attempt finds the result in place and ticks it off.
- **Old tabs**: a tab still running the old code can delete changes until it is reloaded. Slice 1 cannot prevent that, so its release note should ask for a reload.

---

## 3. Tasks & Execution Sequence (When)

Each slice is one PR against `staging`, starts with failing tests, and can be deployed alone. Line counts are estimates.

### PR 1: Stop the silent loss (about 10 files, 600 lines; UI surface: the changes list)

1. `apps/web/src/lib/stores/chat-bridge-durability.contract.test.ts` (new, **cross-layer**): the real `handleChatPush`, IndexedDB, grant store, `ChatBridgeChanges` and writers.
   - 22 label changes: 20 through the worker, 2 live. All 22 present, unrelated labels and hidden status kept.
   - The same after a disconnect and new pairing: 20 held, 0 saved, 0 deleted, 1 notice. Then **Add all** saves 20.
   - A legacy share with `canWrite: true`: all 20 saved. Without the field: 20 held.
   - AI off, a damaged registry, an expired grant and a read-only grant: held.
   - Another vault open: nothing saved, nothing removed.
   - Late replay after a newer edit: conflict, and the newer edit is kept.
2. `chat-bridge-changes.contract.test.ts`: the #6701 test now expects held changes. It must still prove that nothing is saved by itself.
3. `chat-bridge-change-check.ts` (new) with its test; `chat-bridge-changes.svelte.ts`: hold, `add`, no deletion on a failed check.
4. `chat-bridge-grants.svelte.ts` and its test: keep `canWrite`.
5. `ChatBridgeChanges.svelte`, `ChatBridgeSettings.svelte` and their tests: the new texts and buttons, shown also with AI off, not to guests.
6. `apps/web/src/lib/content/help/connect-chatgpt.md`.

### PR 2: Say "saved" only when it is (about 11 files, 500 lines; persistence surface: entity saving)

1. Tests first: a write that throws, saving suspended, and a vault change during the write. For each: not `saved`, and the change stays queued, on the second attempt too. A success test for each writer.
2. `vault/entity-persistence.ts`, `vault/entity-store.svelte.ts`, `vault.svelte.ts`: add `confirmSaved`. `CommitNote` in the engine may answer `unknown`.
3. `chat-bridge-write.ts`, `chat-bridge-create.ts`, `chat-bridge-changes.svelte.ts`: use it.
4. Extend the contract test from PR 1 with one failing write in the batch of 22: 21 saved, 1 waiting, then saved.

> **Split while building.** PR 3a has the engine's `skipped-changes.ts` (in place of `touched-ids.ts`), retry, skip, listening, saving before an answer, the count for the open vault, and a **Discard** that is off while a change is being added. PR 3b has the outcome records (steps 2 and 3) and the rest of step 5.

### PR 3: Reliable saving, count and diagnostics (about 15 files, 950 lines; UI surface: chat app settings)

1. Tests first: lock taken, then free; one entry being edited while the others are saved; a chain on one entry stays in order; a repeat after saving; the 200-record and 30-day limits; no text or keys in records.
2. Engine: `touched-ids.ts` and `receipts.ts` (new), with tests. `changes.ts` (833 lines) only calls them.
3. `chat-answers.ts`: read the records in the same transaction as the queue.
4. `chat-bridge-changes.svelte.ts`, `app-init.ts`, `chat-bridge.svelte.ts`: retry, skip, listen, save before answering. `chat-bridge.svelte.ts` (1,284 lines) gets one injected call only.
5. `ChatBridgePending.svelte` (new), used by `ChatBridgeSettings.svelte`: how many wait here and in other vaults, recent outcomes, connected vault, environment (production or staging), session status, and "Saved on this device" apart from the cloud backup status.
6. Contract test: the same entry read while the page sleeps, wakes and has saved gives the same text.

If this goes over budget, split off step 5 as its own PR.

### PR 4: Check before replacing or leaving a vault (about 14 files, 700 lines; UI surface: confirmations)

1. Tests first: each action with 0 and with 3 waiting changes, and with Cancel. A pull that changes an entry with a waiting change gives a conflict, not an overwrite. Restore leaves the original queue as it was. Delete removes only that vault's rows.
2. `pending-changes-gate.ts` (new): save first, then ask about what remains.
3. `CloudBackupSettings.svelte` (restore), `CloudBackupAttach.svelte` (attach) and `CloudBackupRestorePointsSettings.svelte` (rollback): **Continue and leave them waiting** or **Cancel**, with a pointer to the list. `VaultSwitcherModal.svelte`: a notice on switch, a count in the delete confirmation.
4. Cloud pull: save the queue first, through an injected dependency, with no dialogue.
5. `chat-bridge-background.ts` (`vaultDeleted`): delete the queue and the records, also when the vault had no share.
6. `ChatBridgeChanges.svelte`: **Save a copy** as a local text file, with a warning if it contains GM-only text.
7. Contract test: worker queue, then the real merge planner, then saving.
8. After deployment to `staging`, by hand with real ChatGPT and a disposable vault: the 22-change batch, pairing again, reload, vault switch, restore, and offline then online. Check the saved file first, and then a restore on a second browser profile. Record the results in the issue.

### PR 5: Status for the chat app — HOLD (relay change and new tool)

**Do not start before OpenAI's review of the plugin has ended.** It needs a new tool, a new scan and a new relay deployment. The submitted relay is built from `fix/relay-simple-changes-live`, not from `staging`.

- A read-only tool that gives the status by request ID, from the queue and the records.
- A pending mark on `get_entity` and search replies, also for changes that are held.
- Contract tests in `apps/workers/mcp-relay`, and `smoke.mjs`.

---

## 4. Verification Gate

For each slice:

```bash
git diff --shortstat origin/staging...HEAD
bun run lint:changed
bun run test:changed
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --tsgo --threshold error)
# When packages/chat-bridge-engine is touched (PR 3); it has no lint:types script:
bunx tsc --noEmit -p packages/chat-bridge-engine
bun run fallow:audit
# codex-review on `git diff origin/staging...HEAD`, then:
bun scripts/codex-review-stamp.mjs
```

- Run the tests of the callers as well: the grant, move, label and image tests of the chat bridge (all), the vault save tests (PR 2), and the cloud backup tests (PR 4).
- PRs 1 to 4 must leave `apps/workers/mcp-relay` and the tool definitions in `packages/schema` untouched: `git diff --stat origin/staging...HEAD -- apps/workers/mcp-relay packages/schema` prints nothing.
- Production deployment is a promotion of the web app only. The relay is not deployed.

---

## 5. Decisions for the Maintainer

1. **What happens to waiting changes when a connection ends?** Recommended: hold them for the user. Alternative: save them, as before #6701.
2. **Promote slice 1 to production during the OpenAI review?** Recommended: yes, alone and soon, as production deletes changes too. It changes no tool, schema or relay.
3. **May the page's answers change during the review?** PR 2 can answer `unknown` in place of a false `saved`, and PR 3 `saved` for a repeat. Recommended: yes, as neither changes a tool definition.
4. **Keep outcome records on the device?** Recommended: yes, 200 records or 30 days per vault, without titles or text.
5. **Should a vault switch ask, or only inform?** Recommended: only inform, as the queue is safe. Restore, attach, rollback and delete do ask.
