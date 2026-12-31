# MCP relay decomposition review

Reviewed on 31 December 2026 against `origin/staging` (`78d5f987a`), through
implementation commit `bed8981ae`. General code review and Codex review sweeps
0–8 have no open findings. This publication recovery records the review; it
changes no runtime behaviour.

## Scope and compatibility

`apps/workers/mcp-relay/relay.js` is a 298-line composition and re-export facade.
Its 16 original public exports retain their names and import path. Thirteen
sibling modules own client calls, protocol policy, routing, session lifecycle,
vault selection, background delivery, request delivery, socket ownership, direct
buffers, foreground operations, outbound readiness, outbound exports and direct
transfer orchestration. All are below 500 lines; the largest is 373 lines.

No dead code was listed in the supplied evidence. Reviewed named helpers for
the complex functions against the original implementation. Direct and outbound
foreground operations share settlement, timeout and cleanup through
`sendForegroundOperation`; session renewal checks share `renewIfNeeded`.
Transfer telemetry shares `createTransferTelemetry` while retaining distinct
response fields and the original logging allowlist.

## Review sweeps

0. **Mechanical checks:** Changed-file lint and formatting pass. The impacted
   tests, relay workspace contracts and browser/background contract pass.
   Fallow exits successfully with zero dead-code, complexity and duplication
   findings. Its warning about the facade's `unused-class-member` suppression
   is explained by the explicit injected owner calls in the sibling modules;
   it also emits existing dynamic-loading glob configuration warnings.
1. **Revert check:** `relay-api.test.js` tests credentials, read retry versus
   uncertain writes, foreground partitioning, consent and telemetry projection.
   `relay-modules.test.js` tests every extracted responsibility, including
   expiry, unknown routes, failed serialization, oversized worker replies,
   socket ownership, cancellation, resource zeroing and expired exports.
   The shared foreground lifecycle tests exercise synchronous double settlement
   and timeout cleanup for both direct and outbound operations. Pure moves
   preserve behaviour when reverted; removing a module or disconnecting its
   handler fails imports or these behavioural assertions.
2. **Siblings:** `git grep` confirms consumers in `index.js`, `mcp.js`,
   `consent.js`, `fill-in.js`, worker tests and the web background contract
   still import the facade. Checked direct/outbound probes, foreground writes,
   background handoff, socket replacement/disconnect and legacy/multi-vault
   branches. No consumer import migration is needed.
3. **Input guards:** Credentials, probe acknowledgements, socket JSON and
   export replies retain their original validation. Tests cover malformed
   credentials and JSON, oversized replies, missing affirmative consent,
   wrong socket ownership and revoked or mismatched grants. No new schema or
   model-output parser is introduced.
4. **Heuristics:** No prose heuristics are introduced. Credential and token
   expressions and protocol classification sets retain their original semantics.
5. **Async and persistence:** Compared the extracted await ordering and
   callbacks with the base. Session and selection storage remain on the same
   Durable Object. Selection operations remain serialized after rejection.
   Tests through Wrangler Relay and ChatBridgeConnection check exact image
   SHA-256, single-use transfers, revoked grants after enqueue, cross-vault
   rejection, fetch abortion, consent revocation and pull timeout. Shared
   foreground completion removes pending state and clears timers exactly once;
   direct buffers and outbound reservations retain their separate cleanup.
6. **Worst-case budgets:** Existing contract tests cover image size/timeout
   limits, transfer capacity and staged-buffer purge. The 40-request pending
   cap, two direct-transfer slots, 15 MiB staged-byte cap and hold deadlines
   are unchanged. Extracted loops retain the original collections and work;
   no new network operations or unbounded work are introduced.
7. **Claims:** Line counts and module responsibilities above match the source.
   There are no new user-facing workflows, help requirements, discovery pages,
   storage contracts or telemetry fields. No UI or Svelte worker bundle changes
   require visual checks or a web production build.
8. **Re-review:** Compared the shared helpers, fallbacks, response status mapping,
   credential forwarding and cleanup against the base. This recovery adds only
   review evidence. The final commit must be stamped after committing this
   record, because the local stamp is tied to the exact HEAD SHA.

## Validation and publication recovery

- `bun scripts/lint-changed.mjs --base origin/staging`: passed, including
  changed-file Oxlint and oxfmt.
- `bun scripts/test-changed.mjs --base origin/staging`: 68 tests passed in
  three files.
- `bun run --cwd apps/workers/mcp-relay test`: 216 tests passed in 22 files,
  including Wrangler contract and publishing workflow tests.
- `bunx vitest run src/lib/services/chat-bridge-background.contract.test.ts`
  in `apps/web`: three tests passed.
- `bun scripts/typecheck-changed.mjs --base origin/staging`: exited 0 with
  no workspaces requiring a type check. Only `@codex/mcp-relay` is affected;
  it has no type-check script or TypeScript configuration.
- `bunx fallow audit --base origin/staging`: exited 0 with the warnings above.
- `bun test scripts/codex-review-stamp.test.ts`: one test passed, with three
  assertions covering missing, matching and stale stamps.
- `git diff --check origin/staging...HEAD`: passed.

The review stamp is local Git metadata, not tracked source. After committing
this record, run `bun scripts/codex-review-stamp.mjs` and verify it with
`bun scripts/codex-review-stamp.mjs --check`. Exercise `.husky/pre-push`
locally with the feature ref and staging base on standard input; no network
push or hook bypass is needed. Any later commit requires a fresh review stamp.
