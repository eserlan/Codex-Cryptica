# One background ChatGPT connection per browser Mini-Spec

Issue: [#6588](https://github.com/eserlan/Codex-Cryptica/issues/6588). Related: #6559, PR #6589.

## 1. Specification (What & Why)

### Problem Statement

A browser stores one ChatGPT share for its service worker, but can have several live pairings. When a newer connection takes that slot, ChatGPT may still use the older pairing. Its requests then wake a worker that holds a different key, find nobody to answer, and time out after 25 seconds with advice that cannot help.

The live log of 28 December 2026 fits this: at least 13 reads failed with `push: 201` and no answer while the phone was connected to the relay. After re-pairing, 20 of 20 requests were answered. How the second pairing arose was not observed, and there is no log of the morning's failures.

Reading the code shows a second way into the same state. An older tab that still believes background access is on writes its own share back whenever it is hidden or renewed, and a reloaded one switches itself on again. Either can silently take the slot from the newer connection.

### Scope & Boundaries

- **In Scope**:
  - Turning on background access ends the share that held the slot before.
  - Only a new connection or the user's own click may take the slot. Saving, renewing or reloading an older tab may not.
  - A tab whose connection was ended from elsewhere says so.
  - The relay log no longer says `workerCame: false` when a waiting worker answered.
- **Out of Scope**:
  - Answering for several pairings at once in the service worker.
  - Connections without background access, which keep working side by side while their tabs are open.
  - Moving ChatGPT to the new pairing automatically. The user still enters the new code.
  - Timeouts, retries, and the error text or `INVALID_ARGUMENT` code that ChatGPT sees.

### Acceptance Criteria

- [x] With A in the slot, turning on background access for B stores B and revokes A at the relay. A's client then gets "This connection has ended. Pair again from Codex Cryptica." at once.
- [x] If B cannot be set up, A stays connected and stays in the slot.
- [x] Hiding or renewing A's tab after B took the slot leaves B stored.
- [x] Reloading A's tab does not take the slot from B or end B.
- [x] Turning it on again for the share already in the slot revokes nothing.
- [x] Changes already stored on the device for the vault survive the switch.
- [x] A's open tab shows that its connection was ended from elsewhere, and does not remove B's share.
- [x] A read answered by a worker that was already waiting is logged with `workerCame: true`.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **`apps/web/src/lib/services/chat-bridge-background.ts`**
  - `turnOn`: load the previous share, store the new one, register its push address, and only then POST `/revoke` with the previous key if it differs. On failure, put the previous share back if the slot still holds the new one, or is empty because the new one was disconnected meanwhile.
  - New `renew(share, visibility)`: updates the stored share only if its key still matches, in one database operation (Dexie `update` with a function).
- **`apps/web/src/lib/stores/chat-bridge.svelte.ts`**
  - `refreshBackground` uses `renew` instead of `save`.
  - `restoreBackground` learns whether the share is newly started. A resumed share stays off if another share holds the slot.
  - `END_MESSAGES` gains the new end reason.
- **`packages/chat-bridge-engine/src/types.ts`, `connection.ts`**: new end reason `ended-elsewhere`, mapped from the relay's existing `Revoked` message. Today it counts as `disconnected`, as if the user had done it in that tab, so no notice is shown.
- **`apps/web/src/lib/components/settings/ChatBridgeBackground.svelte`**: one more sentence in the existing help text.
- **`apps/workers/mcp-relay/relay.js`, `README.md`**: `workerCame` is also true when the worker's answer was accepted.
- **Tests**: the co-located tests of the files above, plus the relay and web contract tests.
- **Callers to check**: `chat-answers.ts` reads the same stored row; `chat-bridge-publishing-labels.fixture.ts` and `chat-bridge-changes.contract.test.ts` use the background share.

About 12 files, so one PR.

- **Data Contracts & State Flow**: the row under `CHAT_BRIDGE_BACKGROUND_KEY` in `appSettings` (IndexedDB) keeps its shape. No migration. Stored changes are kept per vault, not per connection, so revoking does not touch them. The relay's routes and messages are unchanged.
- **UI Conventions**: text only, in the existing `text-chrome-muted` paragraph.

Proposed wording:

- Help text: "Only one connection in this browser can do this. Turning it on here ends the other one."
- Ended tab: "ChatGPT was disconnected from another tab or a notification."

### Key Technical Decisions & Tradeoffs

- **End the old connection rather than serve several.** It is a small change, and no forgotten pairing keeps access to a vault for up to 30 days. The cost is one background connection per browser: sharing vault B in the background ends vault A's.
- **Revoke last.** The old connection ends only once the new one is set up, so a failed attempt costs nothing.
- **Revoke is best effort.** If that one call fails, the old pairing behaves as it does today: it times out until it expires. The new connection is unaffected, so no retry queue.
- **The relay does not enforce this.** It cannot tell that two pairings share a browser, and it should not learn that.
- **`workerCame` stays a yes/no.** A worker waiting on a dead connection still logs `false`, which is correct: nobody answered.

### Failure, Edge & Cancellation Paths

- **Expected path**: B starts, takes the slot, A is revoked. ChatGPT on A is told to pair again.
- **Set-up fails** (permission refused, no push key, relay out of reach): A is restored and never revoked.
- **B is disconnected while it is being set up**: treated as a failure, so A is restored.
- **A third share takes the slot during set-up**: it is left alone.
- **A was already expired or revoked**: the relay refuses the call, and that is ignored.
- **A write is in progress on A when it is revoked**: ChatGPT gets the existing "unknown outcome" answer if it had been handed out. It is never sent again.

---

## 3. Tasks & Execution Sequence (When)

One PR to `staging`. The web part goes live with the staging build. The log fix needs a relay deploy, which needs a separate yes.

- [x] **Task 1: Failing tests, background service**: revokes the previous share after success; restores it on failure and on cancellation; same key revokes nothing; a failed revoke still counts as on; `renew` never overwrites another share.
- [x] **Task 2: Background service**: `turnOn` and `renew`.
- [x] **Task 3: Store, tests first**: hide and renew leave B alone; a resumed tab does not take the slot; a new connection and a click do.
- [x] **Task 4: End reason, tests first**: engine mapping, store message, help text.
- [x] **Task 5: Relay log, tests first**: a waiting worker that answers logs `true`; one that never answers logs `false`. Update the README.
- [x] **Task 6: Contract test**: against the real relay code, pair A and B, revoke A as the app does, and check that A gets the "pair again" answer while B's read is still answered.
- [x] **Task 7: Local review**: `codex-review` on `git diff origin/staging...HEAD`, fix findings, then `bun scripts/codex-review-stamp.mjs`.
- [ ] **Task 8: Verification gate**: section 4, then open the PR.
- [ ] **Task 9: After the merge**: comment on #6588 with the findings, ask before deploying the relay, then check on a phone: connect in one tab, connect in a second, and confirm that the old ChatGPT connection says "Pair again" at once.

---

## 4. Verification Gate

```bash
bun run test:changed
# Not always selected by test:changed, so run them by name:
(cd apps/web && bunx vitest run src/lib/stores/chat-bridge src/lib/service-worker/chat-answers src/lib/components/settings/ChatBridge)
bun run lint:changed
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.svelte-check.json --threshold error)
bun run fallow:audit
bun scripts/codex-review-stamp.mjs # after codex-review
```

Also run the relay's own test suite in `apps/workers/mcp-relay`.
