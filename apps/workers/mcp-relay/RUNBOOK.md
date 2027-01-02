# Chat relay runbook (#6646)

How to deploy, check, stop and roll back the relay. Every deploy needs the
maintainer's yes. Merging never deploys the relay.

|         | Staging                                              | Production                                               |
| ------- | ---------------------------------------------------- | -------------------------------------------------------- |
| `--env` | `staging`                                            | `production`                                             |
| Relay   | `https://cc-mcp-staging.espen-erlandsen.workers.dev` | `https://mcp.codexcryptica.com`                          |
| App     | `https://staging.codexcryptica.com`                  | `https://codexcryptica.com`                              |
| Secrets | `TURNSTILE_SECRET_KEY`, `PUSH_KEY`, `PILOT_SECRET`   | `TURNSTILE_SECRET_KEY`, `PUSH_KEY`, never `PILOT_SECRET` |

Run everything in `apps/workers/mcp-relay`. The examples use staging.
`env -u CF_API_TOKEN` keeps an old token in the shell from being used.

## Before the first production deploy

1. Confirm that the account has the Workers Paid plan. The free plan runs out of
   KV writes at roughly 60 daily users.
2. Set a budget alert by email in Cloudflare's billing settings. Do not use the
   spending limit: it applies to the whole account and would also stop
   `oracle-proxy`.
3. Check in Turnstile that the widget of the app's site key
   (`VITE_TURNSTILE_SITE_KEY` in `.github/workflows/deploy.yml`) allows the
   hostnames `codexcryptica.com` and `staging.codexcryptica.com`.
4. Connect two different ChatGPT accounts to two vaults on staging. Each must
   only ever reach its own vault, also after both have refreshed their tokens.
   Do not go live without this test. On 30 December 2026 a script did the same on
   a local relay, with two browsers and one shared client: they stayed apart. That
   does not replace the test in ChatGPT.
5. Deploy, then set both secrets. Until they are there, nobody can connect.
   Make a new `PUSH_KEY` as the README describes. Never reuse the staging one.
6. Wrangler creates the KV namespace on the first deploy. Commit its ID if
   Wrangler adds it to `wrangler.toml`.

## Secrets

Wrangler asks for the value, so it never ends up in the shell history. Never put
a secret in chat, an issue or a commit.

```sh
env -u CF_API_TOKEN bunx wrangler secret put TURNSTILE_SECRET_KEY --env staging
env -u CF_API_TOKEN bunx wrangler secret list --env staging
```

Setting a secret takes effect at once, without a deploy.

## Deploy

1. Use a clean checkout of `origin/staging`, and read what changed since the last
   deploy in `apps/workers/mcp-relay`, `packages/chat-bridge-engine` and
   `packages/schema`.
2. Note the running version, to be able to go back:

   ```sh
   env -u CF_API_TOKEN bunx wrangler deployments list --env staging
   ```

3. Deploy the side that understands both versions first. If the app needs
   something new from the relay, that is the relay.
4. Deploy. A deploy closes open connections for a moment. The app reconnects by
   itself.

   ```sh
   env -u CF_API_TOKEN bunx wrangler deploy --env staging --keep-vars
   ```

5. Run the live checks.

## Prove the address to OpenAI (#6647)

OpenAI's plugin portal shows a token under **Connect MCP server**. It is public.

1. Add `OPENAI_CHALLENGE = "<token>"` to the environment's `vars` in
   `wrangler.toml`, and deploy.
2. Check that `<relay>/.well-known/openai-apps-challenge` shows only the token.
3. Let the portal check it.

## Live checks

```sh
bun check-live.mjs https://cc-mcp-staging.espen-erlandsen.workers.dev https://staging.codexcryptica.com
```

This connects nothing and needs no secret. It leaves three unused registrations,
which expire. The two Claude checks fail where `ALLOW_CLAUDE` is off, as it is in
production. A person must do the rest, in a
disposable vault:

1. An existing connection still answers in ChatGPT.
2. A new connection works: the setup in Settings → AI, then **Allow**.
3. ChatGPT finds and reads an entry, then creates one.
4. With background answers on and the tab closed, ChatGPT still gets an answer.
5. After **Disconnect**, ChatGPT gets no more answers.

If ChatGPT does not know a new tool, open the plugin there, select **Refresh**
and start a new chat.

## Multi-vault staging rollout and `get_vault_context` (#6874)

Staging deploys with `MULTI_VAULT_ENABLED = "true"` in `wrangler.toml`;
production stays `"false"` until the staging rehearsal passes.

1. Deploy the staging relay (`--env staging`). Note: **do not** use `--keep-vars`
   on the first deploy that flips `MULTI_VAULT_ENABLED` from `"false"` to `"true"`,
   or Cloudflare keeps the old variable.
2. Enable `chatBridgeMultiVault: true` in Cloudflare KV `flags:staging` (or test
   with `?flag=chatBridgeMultiVault:1`). Existing pairings from before multi-vault
   was enabled stay usable and report `selectionState: "legacy_single_vault"` /
   `reason: "legacy_single_vault_unregistered"` until re-paired or synced.
3. Open the connector in ChatGPT/Claude, select **Refresh**, and start a new chat
   so the client picks up `get_vault_context`, `list_vaults`, `get_active_vault`,
   and `switch_vault`.
4. Call `get_vault_context` to verify active vault context, OAuth scopes,
   capability status, consent state, and client compatibility.
5. Roll back by setting `MULTI_VAULT_ENABLED = "false"` in `wrangler.toml` and
   redeploying without `--keep-vars` (or running `wrangler rollback`).

## Turn Claude on or off (#6649)

`ALLOW_CLAUDE = "true"` in the environment's `vars` lets Claude and Claude Code
connect as well.
Without it, new Claude sign-ins are refused, and existing ones keep working.
Before turning it on in production, connect a real Claude account on staging:

1. In Claude on the web, add a custom connector with the address `<relay>/mcp`.
2. Connect it, and choose **Allow** in Codex Cryptica, which must say **Claude**.
3. Find, read, create, rename, move and label an entry.
4. See an image, and add one by choosing the file in Codex Cryptica.
5. Come back after more than 15 minutes, so that the token is refreshed.
6. Connect Claude Code too: `claude mcp add --transport http codex-cryptica <relay>/mcp`,
   then `/mcp` there. Codex Cryptica must say **Claude Code**.

## Stop new connections

This is the fastest way to limit damage, and existing connections keep working.
Set `ACCEPT_NEW = "false"` for the environment in `wrangler.toml` and deploy.
Commit it too, or the next deploy turns new connections on again.

To stop everything, remove the relay's route or roll back. Hiding the feature in
the app with the `chatBridge` flag does not end connections.

## Roll back

```sh
env -u CF_API_TOKEN bunx wrangler rollback <version-id> --env staging
```

Then run the live checks. This brings back the old code and variables. It keeps
connections and what is stored. Three things to know:

- Cloudflare refuses to go back past a Durable Object migration. Avoid new
  Durable Object classes for this reason.
- A staging version from before 29 December 2026 knows only the trial password,
  so the current app can keep connections there but not make new ones.
- The app is deployed separately. If the app caused the problem, roll that back.

## When something goes wrong

| What you see                                   | Likely cause                                                                                                             |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------ |
| `Access denied` on every request               | `TURNSTILE_SECRET_KEY` or a variable is missing. Set variables in `wrangler.toml`, never in the dashboard (#6622).       |
| Allow says "could not confirm"                 | `TURNSTILE_SECRET_KEY` belongs to another widget, or that widget does not allow the hostname.                            |
| Allow says "could not run"                     | The user's browser blocks `challenges.cloudflare.com`.                                                                   |
| "No more new connections can be made today"    | `MAX_NEW_PER_DAY` is reached. It starts again at midnight UTC. Look for abuse before raising it.                         |
| ChatGPT cannot start the sign-in               | More than 10 registrations a minute, or ChatGPT uses a new callback address. Run the live checks.                        |
| Graph or audit tools work only now and then    | An old tab or worker answers some of the calls. The user must reload every Codex Cryptica tab and accept the update.     |
| `app_outdated` in an answer                    | The browser still runs an app from before the tool. The user must reload every Codex Cryptica tab and accept the update. |
| Answers stop when the tab is in the background | `PUSH_KEY` is missing or was changed. Users must choose **Allow notifications** in Settings → AI again.                  |

Logs are off on purpose. `bunx wrangler tail --env staging` shows live requests
while it runs. Its output contains addresses with sign-in tickets: do not save or
share it.
