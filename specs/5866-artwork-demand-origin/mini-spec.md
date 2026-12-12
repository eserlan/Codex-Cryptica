# Artwork demand by origin and requested genre

Proposed contract for [#5866](https://github.com/eserlan/Codex-Cryptica/issues/5866), the first part of [#5865](https://github.com/eserlan/Codex-Cryptica/issues/5865).

## 1. Specification

### Problem

A GM asking for a cyberpunk bartender may see a useful science-fiction portrait. Counting that as an exact science-fiction request hides demand for cyberpunk art. Counting a generated result, a subsequent image load and an Adventure encounter as equivalent would also distort the production queue.

### Boundaries

Deliver the shared v4 contract, Worker validation and queries, additive D1 migration, Adventure reporter upgrade, release checks and fixtures for both consumers. Keep the existing D1 binding, catalogue, matcher and rate limiter.

[#5867](https://github.com/eserlan/Codex-Cryptica/issues/5867) owns the generator audit, adapters and successful-run hook. [#5868](https://github.com/eserlan/Codex-Cryptica/issues/5868) owns the admin UI, current-catalogue reassessment, weights and ranking. Defer retention, export, search and variety scoring. No new artwork, model calls, tracking identifiers or UI in this slice.

### Acceptance criteria

- [ ] Two generated observations and one Adventure encounter with identical reviewed cues yield separate counts of 2 and 1 and a combined total of 3. An additional loaded or failed delivery leaves that total unchanged.
- [ ] Cyberpunk and native science-fiction requests using the same portrait remain distinct. A reviewed broader substitute receives at most partial credit. An unsupported genre never becomes a catalogue miss.
- [ ] An evaluated miss has no matched genre. Private choices, insufficient cues, unknown vocabulary, unavailable catalogues and failed image loads cannot create false missing-art candidates.
- [ ] v1–v3 reads, writes, signatures and counts survive migration and rollback. Historical origin, kind and requested genre remain unknown. Existing clients cannot count generator rows accidentally.
- [ ] Invalid combinations, arbitrary strings, extra fields, unverified public IDs, oversized bodies and batches cause zero writes. Disabled reporting, opt-out and unavailable consent cause zero requests. Worker failure never delays or fails play.
- [ ] Staging proves both origins, old-client compatibility, filtered totals, rejection paths and independent rollback using isolated synthetic data.

## 2. Technical plan

### Wire contract

Add `POST` and `GET /api/artwork-demand/v4`. Preserve the current unversioned, v2 and v3 handlers. Use one strict JSON observation per POST and acknowledge a successful write with `{ "ok": true, "protocolVersion": 4 }`. Never downgrade or dual-write a rejected v4 submission.

Extend the classified v3 tuple with the following fields. Keep its catalogue fingerprint, matcher version, reviewed cues, selection, resolution, outcome, gap, candidate quality and display status intact.

| Field            | Meaning and validation                                                                                                                                                                                                                                                  |
| ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `origin`         | Allow `public-generator` and `adventure`. Existing query parameter `source=legacy\|versioned\|all` keeps its protocol meaning. `selectionSource` still describes the image choice.                                                                                      |
| `signalKind`     | Accept only `public-generator/generated` and `adventure/encountered` pairs. A generator observation requires `displayStatus=not-observed` and public selection or no match. Reject private choices and delivery reports from generators.                                |
| `requestedGenre` | Reviewed semantic genre before fallback. Use a separate finite vocabulary including cyberpunk, western, steampunk and post-apocalyptic. Allow null only for Adventure when the original intent is unavailable. Never reconstruct it from a displayed asset or UI theme. |
| `genre`          | Retain the existing evaluation genre used by the matcher and replay tools. Only allow reviewed mappings from requested genre for the subject type.                                                                                                                      |
| `matchedGenre`   | Reviewed genre actually used by the selected public asset. Require catalogue membership and a compatible matching rule, including explicit neutral fallback. Use null for no public selection. Never guess from the first tag of a multi-genre asset.                   |

Keep the original assessment for replay. Derive a separate effective quality in the shared engine and expose it on reads. Do not accept a client-supplied score or weight.

| Evidence                                                                                                | Effective quality for #5868                         |
| ------------------------------------------------------------------------------------------------------- | --------------------------------------------------- |
| Direct compatible match                                                                                 | Preserve exact, partial or fallback                 |
| Explicitly reviewed broader substitute                                                                  | Cap exact at partial. Preserve partial and fallback |
| Evaluated catalogue gap without a selection                                                             | Missing                                             |
| Unsupported mapping, vocabulary or detection failure, private or saved override, unavailable assessment | Excluded                                            |

Use each row once. A fallback that also reports a catalogue gap contributes only to fallback. Keep exact counts available for coverage. A display failure never changes quality. If no reviewed mapping exists, record the limitation in #5867’s coverage matrix and skip the POST. Do not extend the matcher vocabulary merely to accept an unsupported request.

**Contract fixture.** Use a synthetic reviewed `npc` asset tagged science fiction and the existing `innkeeper` cue for a barkeep. With an approved cyberpunk → science-fiction substitution, store `requestedGenre=cyberpunk`, `genre=science-fiction`, `matchedGenre=science-fiction` and derive partial for an otherwise exact result. A direct science-fiction request can remain exact. Remove the approved mapping and the first tuple must be rejected. These tests must work without adding production assets.

### Aggregation and compatibility

Use the next additive migration under `apps/workers/oracle-proxy/migrations/` to create `artwork_cue_demand_v4` in the **existing** database. Older queries scan `artwork_cue_demand` without a protocol ceiling. A separate aggregate table keeps those readers safe even after Worker rollback. Leave the old table writable and untouched. No backfill or raw event table.

- Reuse the v3 aggregate columns and add origin, signal kind, requested genre and matched genre. Compute the signature server-side from a v4 namespace, canonical v3 tuple and all four dimensions in fixed order with explicit nulls. Canonicalise reviewed cue sets before hashing. Atomically increment `hit_count` by one on conflict and update the timestamp. Never trust a supplied count.
- The v4 reader combines both tables with `UNION ALL`. Project null dimensions for older rows. Keep their original genre available for replay. Expose historical rows separately, including a filter for unknowns. Do not count them in attributed totals. Preserve existing redaction and withhold unverifiable asset IDs.
- Add allowlisted filters for origin, signal kind, requested and matched genre alongside existing source, type, genre, classification and version filters. Reject invalid filters. Default demand counts to `displayStatus=not-observed`. Keep Adventure delivery rows available through explicit delivery filters only.
- Return raw `observationCount` per signature, effective quality and grouped totals by origin and kind. Apply filters and compute totals before the bounded detail limit. Use deterministic ordering and parameterised SQL. A truncated detail page must never masquerade as the full demand total.

### Privacy, failure and rollout

In `packages/adventure-artwork-engine/src/`, keep v4 types, validation, genre mapping and signature inputs in focused modules exported through the existing demand entry point. Reuse `demand-telemetry.ts` and `demand-payload.ts` checks. Keep the protocol version independent of matcher version. Bump the latter if matching or classification semantics change.

In `apps/workers/oracle-proxy/src/`, extend dispatch in `artwork-demand.ts` and filters in `artwork-demand-query.ts`. Isolate v4 parsing and persistence. Check origin and the existing shared artwork rate bucket before writes. Reject a missing or failing limiter on v4 with a confirmed pre-write 503. Cap actual body bytes at 8 KiB before JSON parsing, including chunked requests. Reject arrays and unknown properties. Return 413 for oversize, 400 for malformed tuples and 429 for throttling. Keep IP-derived limiter keys out of aggregates and logs. Anonymous callers can fabricate plausible requests within limits. Counts measure observations, never unique people.

In `apps/web/src/lib/services/adventure/artwork/artwork-demand-reporter.ts`, inject eligibility, transport and clock through the constructor. Keep current Adventure readiness, bounded session deduplication and separate delivery semantics. #5867 will deduplicate per completed run in memory. Never transmit run IDs, nonces, names, prompts, prose, raw labels, private paths or user, session or vault identifiers.

The default-off `artworkDemandTelemetry` feature flag controls rollout. It cannot establish public user consent. Require affirmative permission covering anonymous artwork reporting and honour all opt-outs. If permission cannot be verified, keep public reporting off. Recheck eligibility before sending and retrying. Drop queued work on revocation and cancel pending requests where possible. Never replay an ambiguous write.

Accept only a v4 acknowledgement. Retry only 429 or an explicit v4 pre-write retryable 503, at most three attempts total and at least 60 seconds apart. Keep reporting asynchronous and independent of generation, image loading and gameplay. No persistent retry queue.

Roll out migration → compatible Worker → Adventure client → eligible generator client. Roll back clients first when possible. Older Workers ignore the new table and reject the new path. Retain v4 data for recovery. Count genuine staging and production runs together by default. Derive environment from the allowed browser Origin, include it in the signature and expose an environment filter. Keep separate rollout flags. Use isolated bindings for synthetic QA. No production migration, deployment or flag changes as part of drafting this spec.

## 3. Tasks and execution order

- [ ] Write failing paired fixtures for the genre example, origin separation, invalid tuples, private selections and delivery exclusion. Include sensitive canaries in rejected requests and assert no echo, persistence or logging.
- [ ] Implement the shared contract and derived quality. Pin v3 fixtures and verify reordered cues produce the same v4 key.
- [ ] Test the additive migration on seeded v1–v3 data, repeated upserts and old-reader rollback. Implement bounded Worker writes, filters and totals. Test missing limiter, throttling, malformed and chunked bodies, duplicate counts and a detail limit of one.
- [ ] Upgrade the Adventure reporter with fake-clock tests for consent changes, cancellation, ambiguous responses and old-server rejection. Publish reusable fixtures for #5867 and #5868.
- [ ] Update `docs/adventure-artwork-demand.md` and `docs/adventure-artwork-backlog.md` with field definitions, consent gates, examples, rollout and recovery. Demonstrate the acceptance counts against isolated staging D1 before enabling public traffic.

## 4. Verification gate

Run focused engine, Worker migration/query and web reporter tests first. Verify no regression in v3 replay or backlog readers. Run only impacted checks.

```bash
bun run test:changed
bun run lint:changed
bun scripts/affected-workspaces.mjs --base origin/staging
(cd apps/web && bun run check)
bun run fallow:audit
```

Type-check the other affected workspaces using their scoped checks. Before pushing or opening a PR, run `codex-review` sweeps 0–8 on `git diff origin/staging...HEAD`, resolve findings and record the reviewed commit with `bun scripts/codex-review-stamp.mjs`.
