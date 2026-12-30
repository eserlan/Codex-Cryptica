# List Codex Cryptica in ChatGPT's plugin directory (#6647) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

To connect ChatGPT, a user must add our server by hand: turn on developer mode, paste an address and choose the sign-in type. With a directory listing they find Codex Cryptica, choose **Connect**, and then **Allow** in the app.

### What OpenAI's rules say now

Read on 30 December 2026: [guidelines](https://developers.openai.com/plugins/plugin-guidelines), [submission](https://developers.openai.com/plugins/deploy/submission), [review](https://developers.openai.com/plugins/deploy/app-review). A submission is now a ZIP file with a manifest, uploaded in OpenAI's portal.

| Rule                                                                            | Where we stand                                                          |
| ------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| A demo account with a login, sample data and no extra steps                     | **Blocker.** We have no accounts, and the pages do not cover that case. |
| No trial or demo plugins                                                        | Needs the production relay, with `chatBridge` on for everybody.         |
| Tools that overwrite or remove anything set `destructiveHint: true`             | Four tools say `false` and should not, see below.                       |
| A privacy policy, terms and a support contact, each with its own address        | Privacy and terms exist. There is no support page.                      |
| Suitable for ages 13–17, and only content we may use                            | Use the `fantasy` sample only. Others are based on well-known brands.   |
| Proof that we own the domain: a token at `/.well-known/openai-apps-challenge`   | The relay has no such address yet.                                      |
| Five positive and three negative test cases, a video, an icon and listing texts | To be made.                                                             |
| A verified person or company, in an OpenAI project without EU data residency    | The maintainer does this.                                               |

**Not stated by OpenAI:** how an app without accounts is reviewed; whether the published plugin uses another callback address than the one our relay accepts; how long review takes.

Two rules could be read against us: no "pass-through intermediary software layers" and no "relay queries". Both are about other companies' services without permission. Our relay leads only to our own app, and the submission should say so.

### Decisions

| #   | Question                         | Recommendation                                                                                                                                                                                                                                                        |
| --- | -------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | How does a reviewer get a vault? | A **Use a sample world** button in the Allow window, shown when the open vault is empty. It creates an ordinary vault with sample entries. No login is needed, and the reviewer sees the real product. It also helps new users, who otherwise connect an empty vault. |
| 2   | Who answers support questions?   | A public `/support` page that links to Discord and GitHub issues. No private email address.                                                                                                                                                                           |
| 3   | Correct the four tool hints?     | Yes. ChatGPT may then ask for confirmation more often, for example when it removes a label.                                                                                                                                                                           |

**If OpenAI insists on a login (decision 1):** host a sample vault that the relay answers for itself, behind a reviewer name and password. That is a second product to maintain and does not show the real one, so it is only the fallback. Ask OpenAI support as soon as the portal gives us a plugin ID, before making the video.

### Scope & Boundaries

- **In Scope**: the sample world, the tool hints, the domain proof, the support page, corrected policies, the submission files, and pointing **Connect ChatGPT** at the listing.
- **Out of Scope**: the production relay deploy and turning on `chatBridge` there (#6646, separate approvals); a hosted demo vault, unless OpenAI requires it; Claude (#6649).

### Acceptance Criteria

- [ ] In a fresh browser, a person goes from **Connect** in ChatGPT to an answer about a sample entry, without an account and without leaving the Allow window to set anything up.
- [ ] The sample world is a new vault. It never changes or adds to an existing one.
- [ ] Every tool has three hints that match what it does, and a test fails if a new tool lacks one.
- [ ] The domain address returns exactly the token, and 404 when none is set.
- [ ] The privacy policy describes what **Allow** covers.
- [ ] All eight test cases pass against production before submitting.

---

## 2. Technical Plan (How & Where)

### Tool hints

`destructiveHint` becomes `true` for these. OpenAI's rule includes tools that overwrite "even in only select modes", and says that being able to undo does not count.

| Tool                   | Why                                                    |
| ---------------------- | ------------------------------------------------------ |
| `update_entity_labels` | can remove labels                                      |
| `move_entity`          | replaces the parent                                    |
| `detach_entity_image`  | removes the image from the entry                       |
| `add_entity_image`     | with `setAsPrimary`, replaces the entry's main picture |

`request_image_transfer` still tells ChatGPT to look for a consent switch in Settings → AI, which is gone. Correct that text too.

### Affected files

- `apps/workers/mcp-relay/update.js`, `move.js`, `packages/schema/src/chat-bridge-images.ts`: hints and text.
- `apps/workers/mcp-relay/index.js`, `wrangler.toml`: `GET /.well-known/openai-apps-challenge` returns the `OPENAI_CHALLENGE` variable as plain text. The token is public by design.
- `apps/web/src/lib/stores/chat-bridge-connect.svelte.ts`, `ChatConnectForm.svelte`: the sample world button. It uses `vaultRegistry.createVault` and the existing `fantasy` sample. It does not use demo mode, whose data is not saved and cannot be shared.
- `apps/web/src/routes/(marketing)/support/`: the support page. Check the discovery registry first.
- `apps/web/static/PRIVACY.md`, `TERMS.md`: the terms still say that all AI features use Google Gemini.

No migration is needed. The sample becomes an ordinary vault.

### Failure, Edge & Cancellation Paths

- **The sample cannot be loaded or saved:** say so, keep the sign-in request unused, and leave no half-filled vault behind.
- **The user already has entries:** do not offer the sample.
- **The user closes or declines after creating it:** the vault stays, and nothing is shared.
- **ChatGPT uses another callback address once listed:** the relay refuses it, so sign-in fails for everybody. Read the address in the portal and add exactly that one before publishing.

---

## 3. Tasks & Execution Sequence (When)

- [ ] **PR 1**: this plan and the corrected privacy policy.
- [ ] **PR 2 (relay)**: hints, description text and the domain address, each with tests. Staging relay deploy.
- [ ] **PR 3 (app)**: the sample world in the Allow window, with a contract test that reads a sample entry through the real relay code.
- [ ] **PR 4 (site)**: the support page and the terms.
- [ ] **Maintainer**: verify the publisher in OpenAI's portal, start a draft, and send OpenAI the question about reviewing without accounts.
- [ ] **Release**: the production relay and flag, each with the maintainer's approval (`apps/workers/mcp-relay/RUNBOOK.md`).
- [ ] **Submission**: manifest, listing texts, icon, test cases and video. Pictures and video go to R2. Then submit.
- [ ] **After approval**: **Connect ChatGPT** opens the listing. Keep the manual steps for people who cannot use it.

---

## 4. Verification Gate

```bash
bun scripts/test-changed.mjs --base origin/staging
bun scripts/lint-changed.mjs --base origin/staging
bunx svelte-check --tsconfig ./tsconfig.json --threshold error # in apps/web
cd apps/workers/mcp-relay && bunx vitest run
bun scripts/discovery-audit.mjs # PR 4
bunx fallow audit --base origin/staging --format json --quiet --explain --gate-marker agent
# codex-review on git diff origin/staging...HEAD, then:
bun scripts/codex-review-stamp.mjs
```
