# Public relay without a trial password (#6646) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

Only people with the shared trial password can connect ChatGPT, and only from staging. One caller can also use up the limit of 10 requests a minute for everybody. Production needs its own relay that any user can connect through, and that holds up when somebody abuses it.

### Decisions

The maintainer agreed to 1–3 on 29 December 2026. The plan in 4 is still to be confirmed.

| #   | Question                                            | Recommendation                                                                                                                                           |
| --- | --------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Address?                                            | `mcp.codexcryptica.com`. ChatGPT connections are tied to it, so changing it later makes every user connect again.                                        |
| 2   | What replaces the password?                         | Cloudflare Turnstile, which the app already uses for publishing. No account needed, and usually no puzzle. It runs only after the user clicks **Allow**. |
| 3   | A daily cap on new connections?                     | Yes, 200 a day to begin with. Existing connections keep working when it is reached.                                                                      |
| 4   | Is the Cloudflare account on the Workers Paid plan? | **Please check.** The Free plan is too small, see Cost.                                                                                                  |

### Scope & Boundaries

- **In Scope**: a production relay with its own storage and secrets; Turnstile instead of the password, on staging too; limits per caller; a cap and an off switch; ChatGPT's preferred client identification; privacy text; a runbook.
- **Out of Scope**: turning on `chatBridge` in production, which is a separate decision; the ChatGPT directory (#6647); Claude (#6649).

### Acceptance Criteria

- [ ] A new user on production CC connects with no password. Until the flag is on, test this with a local flag override.
- [ ] A caller who reaches a limit gets a clear "wait a minute", and another caller is not affected.
- [ ] A staging key, sign-in ticket or access token is refused in production, and the other way round.
- [ ] If Turnstile fails or cannot be reached, nothing is shared and the user can try again.
- [ ] At the daily cap, new connections are refused with an explanation and existing ones still answer.
- [ ] **Launch gate:** a sign-in link sent from one ChatGPT account to another person does not give the sender access. This must be tested with two real accounts; see `specs/6644-mcp-allow-button/mini-spec.md`.

---

## 2. Technical Plan (How & Where)

### Limits

Cloudflare's rate limiter counts per location and is approximate. It advises against IP addresses as keys, because many users can share one. ChatGPT's own servers certainly do. So:

| Request                                          | Comes from         | Limit                                                                     |
| ------------------------------------------------ | ------------------ | ------------------------------------------------------------------------- |
| `/pair`                                          | the user's browser | a valid Turnstile token, plus 10 a minute per IP address                  |
| `/authorize`, `/request`, `/approve`, `/decline` | the user's browser | 20 a minute per IP address and path                                       |
| `/token`                                         | ChatGPT's servers  | 10 a minute per connection                                                |
| `/mcp`                                           | ChatGPT's servers  | 120 a minute per connection, next to today's limit of 40 waiting requests |
| `/register`                                      | nobody             | does not exist in production                                              |

- The calls from an app that is already connected (`/connect`, `/take` and so on) are limited to 120 a minute per IP address and path.
- IPv6 addresses count per /64 block.
- Per connection means the session ID. **Never use the client ID:** with the change below, all ChatGPT users share one.
- The daily cap needs an exact count, so one small Durable Object counts new connections. It is asked only after Turnstile has passed.
- `ACCEPT_NEW = "false"` in the config stops all new connections.
- The numbers are starting points. Adjust them after seeing real use.

### Signing in from ChatGPT

- OpenAI [prefers](https://developers.openai.com/apps-sdk/build/auth) that ChatGPT identifies itself with a public document (CIMD) instead of registering. Its document is `https://chatgpt.com/oauth/client.json` and names the callback we already use. That callback needs `iss` in every sign-in answer, which staging already advertises.
- Our OAuth library supports this. It needs the `global_fetch_strictly_public` compatibility flag, and we test on staging that image downloads and push messages still work with it.
- The library fetches whatever document address it is given. The relay must refuse any client ID except ChatGPT's **before** the library sees it, on both `/authorize` and `/token`.
- Production offers no registration, so strangers cannot fill the client store. Staging keeps it for its existing connections.

### Keeping staging and production apart

- `[env.production]` gets its own Worker, KV namespace, Durable Objects, rate limit IDs and `PUSH_KEY`. `ORIGIN`, `APP_ORIGIN` and the limits live in the repo, as #6622 asks.
- The app picks the relay with `IS_STAGING`. Its saved connections already stay apart, because the two sites have different origins.
- `/pair` accepts a Turnstile token, or the old password if `PILOT_SECRET` is set. Staging keeps that secret for the test page and `smoke.mjs`. Production never has it, and there `/fixture` answers 404.

### Images from ChatGPT

OpenAI documents no list of file hosts, so there is no safe general rule. Production allows `*.oaiusercontent.com` plus the exact hosts we have seen. For any other host, ChatGPT is told to ask the user to choose the image in CC, which already works. A new host is a one-line config change, never a pattern. We should also ask OpenAI for a list.

### Privacy text

The privacy page and the Connect ChatGPT article should say:

- What ChatGPT asks for and the answers pass through Cloudflare's memory to OpenAI. We do not store them.
- Images are held for up to 120 seconds, and only if the user turned them on.
- We store hashed keys, the client's name, expiry times and, for background answers, the browser's push address. These go when the connection ends or after 30 unused days. Verify this before publishing the text.
- Turnstile and the limits process the user's IP address.
- What OpenAI keeps is up to the user's ChatGPT settings and OpenAI's terms.

### Cost

An estimate for heavy use: every user connected 8 hours a day with 50 tool calls a day, on Cloudflare's December 2026 prices.

| Heavy daily users | Extra per month, on top of the $5 Paid plan |
| ----------------- | ------------------------------------------- |
| 100               | $0                                          |
| 1,000             | about $26                                   |
| 5,000             | about $148                                  |

- Nearly all of it is Durable Object time. I assumed 10 billed seconds per call, which is probably high. **Measure it on staging before launch.**
- The included usage is shared with `oracle-proxy`, so the real extra cost can be higher.
- The Free plan allows 1,000 KV writes a day. Refreshing sign-ins would use that up at about 60 such users.
- **Set a budget email alert, not Cloudflare's spending limit.** The Workers limit covers the whole account, so abuse of the relay would also stop `oracle-proxy`.

### Affected files

- **Relay** (`apps/workers/mcp-relay/`): `index.js`, new `limits.js`, `turnstile.js` and `client.js`, `wrangler.toml`, `deploy-config.test.js`, `smoke.mjs`, `README.md`.
- **Engine** (`packages/chat-bridge-engine/`): `connection.ts` sends a Turnstile token instead of a password, and gains end reasons for "busy" and "full".
- **Web** (`apps/web/src/lib/`): `config/chat-bridge.ts`, `stores/chat-bridge.svelte.ts`, `stores/chat-bridge-connect.svelte.ts`, `ChatConnectForm.svelte`, `ChatBridgeStart.svelte`, `services/publishing/turnstile.ts` (a new action), the help article and the privacy page.
- **Storage**: no migration. The app removes the saved trial password from the device.

### Failure, Edge & Cancellation Paths

- **Expected**: Allow → Turnstile → connection → back to ChatGPT.
- **Turnstile blocked, for example by an ad blocker**: explain it, keep the dialog open and offer another try. The sign-in stays valid for its ten minutes.
- **Limit or cap reached**: a plain message saying when to try again. Limits never end an existing connection.
- **Cancelled while Turnstile runs**: nothing is opened or shared.
- **ChatGPT's document cannot be fetched**: a new sign-in fails safely. Test what happens to a refresh; a short outage must not disconnect people.

---

## 3. Tasks & Execution Sequence (When)

Each slice is its own PR to `staging`, with tests first.

- [x] **PR 1: Limits and Turnstile in the relay.** Password still accepted where configured. Contract tests: a missing, reused or wrong-site token is refused; one caller at the limit does not block another; the cap refuses new connections only.
- [x] **PR 2: ChatGPT identification and the production config.** Contract tests: a foreign client ID is refused without a fetch; `iss` is in both approved and declined answers; staging credentials fail in production.
- [x] **PR 3: App without the password.** Turnstile on Allow, relay per environment, help and privacy text. A cross-layer test runs the real engine against the real relay.
- [ ] **PR 4: Runbook.** Deploy, rollback and live checks. Rollback means going back to the previous Worker version; `ACCEPT_NEW` is the quick stop.
- [ ] **Staging check**: deploy, measure Durable Object time, and connect real ChatGPT. Includes the two-account test.
- [ ] **Production deploy**: create the secrets and deploy to `mcp.codexcryptica.com`, then run the live checks. Every Worker deploy needs the maintainer's yes. The flag stays off.

Before each PR: `codex-review` on `git diff origin/staging...HEAD`, then `bun scripts/codex-review-stamp.mjs`.

---

## 4. Verification Gate

```bash
bun scripts/test-changed.mjs --base origin/staging
(cd packages/chat-bridge-engine && bun test)
(cd apps/workers/mcp-relay && bunx vitest run)
(cd packages/help-engine && bun run test) # when a help article changes
bun scripts/lint-changed.mjs --base origin/staging
(cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error)
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```

Prices and limits: [Workers](https://developers.cloudflare.com/workers/platform/pricing/), [Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/), [KV](https://developers.cloudflare.com/kv/platform/pricing/), [rate limiter](https://developers.cloudflare.com/workers/runtime-apis/bindings/rate-limit/), [spending limit](https://developers.cloudflare.com/workers/platform/spend-management/). Read on 29 December 2026.
