# Connect ChatGPT with an Allow button (#6644) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

To connect ChatGPT, a user copies a pairing code from CC Settings and pastes it on the relay's sign-in page. When CC and ChatGPT are in the same browser, CC can approve the request itself.

### Scope & Boundaries

- **In Scope**: a single-use connect request on the relay; an Allow dialog in CC; the pairing code as a fallback.
- **Out of Scope**: removing the trial password (#6646), pausing on vault switch (#6645), restyling the relay page and setup guide (#6648), Claude (#6649).

### Acceptance Criteria

- [ ] In one desktop browser, connecting needs no code: open CC from the sign-in page, click **Allow**, and ChatGPT finishes in its own tab.
- [ ] The dialog names the vault and the client, and says that GM lore is shared and that edits are saved at once.
- [ ] No vault open, a guest vault and AI turned off each explain what to do and never offer Allow. An existing connection is named before it is replaced.
- [ ] Cancel, expiry and a reused request share nothing.
- [ ] The pairing code still works.
- [ ] CC refuses to show Allow inside a frame, and Allow is never focused by default.

## 2. Technical Plan (How & Where)

### Flow

1. `GET /authorize` checks the OAuth request as before, stores it for ten minutes in its own Durable Object, and links to `APP_ORIGIN/#connect=<ticket>`. The link opens a new tab and keeps the opener.
2. CC removes the ticket from the address bar, asks the relay who is connecting (`POST /request`), and shows the dialog.
3. **Allow** starts a session exactly as **Get a pairing code** does, then sends the ticket and that session's code to `POST /approve`. The relay uses up the ticket, claims the session with the code, completes the OAuth grant and returns the ChatGPT address.
4. CC posts that address to `window.opener`, addressed to the relay's origin only. The sign-in page accepts it from the app's origin only, checks that it is the allowed ChatGPT callback, and goes there. CC stays open, because its tab holds the connection.
5. **Cancel** uses up the ticket through `POST /decline`, and ChatGPT gets the standard `access_denied`.

If the opener is gone, CC shows a **Finish in ChatGPT** link that opens in a new tab.

### Who started it?

- A ticket link sent to somebody else is harmless to them: the answer only goes to a sign-in page open in the browser that approved. The relay page never polls, so the sender's own page learns nothing.
- A full sign-in link sent to somebody else ends at ChatGPT's callback in the victim's browser. ChatGPT must reject it, because the `state` belongs to the sender's session. That is ordinary OAuth, and the pairing code has the same dependency. **We cannot prove it from our side: test it with two ChatGPT accounts before the public relay (#6646).**
- The dialog tells the user to continue only if they just started this.

### Touchpoints

- **PR 1, relay and engine**: `apps/workers/mcp-relay/connect-request.js` (storage), `consent.js` (routes), `relay.js`, `index.js`, `README.md`; `packages/chat-bridge-engine/src/connect-request.ts`; tests on both sides, including a contract test with the real Worker and the real engine.
- **PR 2, app**: a store and a dialog under `apps/web/src/lib`, opened from `(app)/+layout.svelte` like the image handoff link, plus the help article.
- **Persistence**: the ticket's Durable Object only, deleted on use or after ten minutes. Nothing new in the browser.
- **Deploy order**: web build first, then the relay, or the link opens an app that ignores it.

### Failure, Edge & Cancellation Paths

- Expired, unknown or used ticket: `410`, and CC asks the user to connect again from ChatGPT.
- The session cannot be opened (wrong password, offline, rate limited): the ticket is untouched, so the user can retry.
- The relay refuses after the session was opened: CC ends that session, so nothing stays shared.
- Phones: whether ChatGPT's in-app browser can see the user's vaults is untested. The code stays available.

## 3. Tasks & Execution Sequence (When)

- [ ] **PR 1**: tests, relay request storage and routes, engine client.
- [ ] **PR 2**: tests, store, dialog, layout link, help article.
- [ ] Deploy web, then relay, and check with real ChatGPT.

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web
bun run fallow:audit
```
