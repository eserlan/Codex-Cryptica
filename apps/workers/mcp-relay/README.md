# CC relay pilot (#6473)

This staging experiment connects a single operator and a single synthetic vault.
It never imports CC code, enumerates OPFS or opens an existing CC vault. Use a
dedicated origin and a fresh browser profile. The fixture writes a fixed sample
to its own synthetic-voice file every time it connects.

The Worker serves OAuth discovery, restricted dynamic client registration and
a stateless Streamable HTTP subset at /mcp. The Cloudflare OAuth provider uses
OAUTH_KV for client and grant data. An exact callback, PKCE S256, explicit
consent and the pilot password gate a vault:read grant. One Durable Object
accepts one browser via a single-use 30-second ticket. A five-second timeout
bounds each of eight in-flight reads. No offline queue or note cache.
The Worker, browser and client can see the query and returned text.

## Run locally

From the repository root install the frozen Bun workspace and Playwright Chromium.
In apps/workers/mcp-relay use a disposable password and the local loopback port.
Keep the shell open. The smoke test runs the real OAuth code flow and uses an
intercepted redirect, so it never submits the code to ChatGPT.

```sh
export PILOT_SECRET="$(openssl rand -hex 32)"
export ORIGIN=http://127.0.0.1:8791
export CALLBACK=https://chatgpt.com/connector_platform_oauth_redirect
bunx wrangler dev --local --env staging --ip 127.0.0.1 --port 8791 \
  --var ORIGIN:"$ORIGIN" --var CALLBACK:"$CALLBACK" --var PILOT_SECRET:"$PILOT_SECRET" &
# Wait for Wrangler to report Ready
bun run smoke
# Stop the background dev server
kill %1
```

Only use --var for the throwaway local secret. The smoke script checks discovery,
rejected registrations and credentials, cross-origin denial, token exchange,
offline and duplicate-browser behaviour, search and read, and rejects private
IDs, extra routing fields and writes. Set CHROMIUM to override the browser path.

`bun run test` covers the same routes in CI without a browser. It starts the
real Worker locally and runs the fixture script against an in-memory file.

## Isolated staging rehearsal

1. Use a separate staging account or namespace. Run
   `bunx wrangler deploy --env staging --dry-run` and inspect the bindings.
   Use Wrangler resource provisioning for a fresh OAuth KV namespace and retain
   the resulting binding ID for later deploys. Never reuse Oracle resources.
2. Deploy with `bunx wrangler deploy --env staging`. With missing configuration
   the handler denies requests. Set ORIGIN to the exact HTTPS workers.dev origin
   without a trailing slash. Set CALLBACK to the exact ChatGPT OAuth redirect
   shown for this connector. Supply both as staging variables on redeploy.
   If discovery must run before ChatGPT shows its callback, use the stable
   callback above provisionally and replace it before registration.
3. Set a random 32-byte password using
   `bunx wrangler secret put PILOT_SECRET --env staging`. Never enter the
   password into chat. /register, /authorize and /fixture each accept about ten
   requests a minute across all callers, then answer 429. Cloudflare counts per
   location, so this slows a flood but is not an exact cap, and a flood can
   also lock you out for a minute. Limit the trial window.
4. Open /fixture on the staging origin. Enter the password and leave the tab
   connected. In ChatGPT web add the HTTPS /mcp URL with OAuth and dynamic
   client registration. Approve only the synthetic read grant on the Worker.
   Confirm that exactly search_entities and get_entity are discovered.
5. Ask what Writing Voice says about humour. Close the tab and repeat a fresh
   tool call. Verify the tool reports unavailable. Record redacted results in
   #6473. Disconnect the plugin, remove the Worker and dispose of pilot KV data.

All authorised clients share the same synthetic session. Access tokens last
15 minutes and refresh tokens one hour. Rotating the password alone does not
invalidate issued tokens. No production deployment, real vault pairing,
multi-user isolation, write approval or general MCP conformance is claimed.
