# Candidate words from model visual cues Mini-Spec

Implements [#5885](https://github.com/eserlan/Codex-Cryptica/issues/5885) (epic [#5886](https://github.com/eserlan/Codex-Cryptica/issues/5886), 03/03). Builds on #5882 (NPC `visualCues`) and the demand and curation work in #5865–#5868. Deliberately does **not** depend on #5883 or #5884 (see Decisions).

## 1. Specification

### Problem

Since #5882 the NPC generators ask the model for open-ended `visualCues` (`packages/generator-engine/src/public-npc.ts`, `parseVisualCues`). `projectOutput` in `apps/web/src/lib/components/seo/generator-artwork-subjects.ts` merges them into the labels, and `reviewedFields` in `packages/adventure-artwork-engine/src/generator-demand.ts` passes them on. `collectArtworkDemandPayloads` then keeps only reviewed vocabulary, so model words such as "scarred", "hooded" or "tattooed" are thrown away. We can count vocabulary gaps but not name them. To grow the vocabulary and gallery from real use, Admin needs a privacy-guarded, thresholded list of the unknown words that models actually report.

### Scope

- **In scope**
  - A pure extractor in the artwork engine that turns model `visualCues` into at most 4 candidate words, with name and echo filtering. Vocabulary membership goes through **one** function (`isKnownArtworkWord`).
  - A separate public write endpoint `POST /api/artwork-demand/candidates`. The v4 demand payload, `ARTWORK_MATCHER_VERSION` (10) and `ORIGIN_DEMAND_PROTOCOL` stay unchanged.
  - D1 migration `0006_artwork_candidate_words.sql`: per-day aggregate counts and Admin decisions.
  - Admin `GET /api/admin/artwork/candidates` (threshold enforced in SQL) and `PUT /api/admin/artwork/candidates/decision`.
  - A "Candidate words" view in Admin → Vaults → Artwork, with **Add to vocabulary** (a copyable code snippet for now) and **Ignore**.
  - Docs: a privacy section, the curation workflow, and corrections to the generator docs.
- **Out of scope**
  - Adventure Mode candidates. `hasUnmappedPersonCue` stays a boolean. Its labels can contain player-typed or campaign text, which this issue forbids as a source.
  - Labels, form fields, titles, prose, campaign context and two-word cues are never candidates.
  - Vocabulary as data or an Admin editor (#5883/#5884). Any automatic vocabulary change.
  - Public (anonymous) read access to candidates. No GET on the public path.
  - Server-side retries, a durable outbox, cron retention, monster or location candidates (no generator emits `visualCues` for them yet; the schema allows them).

### Acceptance criteria

- [ ] A run whose model `visualCues` include an unknown single word (for example "scarred") posts one candidate report and adds one count to `(scarred, npc, <genre>, <env>, <day>)`.
- [ ] A run where only user-typed context (`campaignContext`, form text) or labels contain "scarred", and the model cues do not, posts no candidate for it.
- [ ] The model echoing a word from user-typed form text is dropped (echo guard).
- [ ] Never recorded, each covered by a test: title tokens; words that appear capitalised mid-sentence in the generated title, summary, content or lore; multi-word cues; strings shorter than 3 or longer than 24 characters; digits and other symbols; known vocabulary, synonyms, creature cues and generator aliases.
- [ ] The Worker validates the payload itself: strict keys, ≤ 512 bytes, ≤ 4 words, allowed origin, rate limit. Malformed input gets 400 and writes nothing. Known words are dropped silently.
- [ ] Admin GET never returns a word below **5 runs on 2 or more distinct UTC days** (summed across type, genre and environment). Tested with 4/5 runs and with 1/2 days.
- [ ] With the flag off, Global Privacy Control on, an origin not on the allowlist, or `navigator.webdriver` set, no candidate request is sent.
- [ ] An old Worker without the route rejects the request harmlessly (no write, no LLM call), and v4 demand reports are unaffected (see Compatibility).
- [ ] In Admin, an operator can pick a facet for a candidate and copy a correct snippet for `cues.ts`/`creature-cues.ts`, then mark it **Added**. **Ignore** hides the word. Both are audited. Full "appears in the vocabulary" waits for #5884 (Open question 1).
- [ ] Docs updated: `docs/adventure-artwork-demand.md` (privacy), `docs/adventure-artwork-backlog.md` (workflow), `docs/adventure-artwork-generators.md` (the "names and free text never leave the page" sentence).

---

## 2. Technical plan

### Data flow

```
model JSON → parseVisualCues (generator-engine, unchanged) → output.visualCues
  → captureGenerator closure (generator-artwork-subjects.ts)
      extractCandidateWords({ visualCues, title, generatedText, userText })   ← engine, pure
  → batch { genre, subjects, candidates }
  → GeneratorArtworkReporter.report: enabled() → existing v4 rows (unchanged)
                                     → one POST /api/artwork-demand/candidates (single attempt)
  → Worker artwork-candidates.ts: validate → multi-row UPSERT into artwork_candidate_words
  → Admin GET (threshold, retention purge) → ArtworkCandidateWords.svelte
```

### Engine: `packages/adventure-artwork-engine/src/candidate-words.ts` (new)

Exports (also from `src/index.ts`, plus a new package subpath `"./candidate-words"` for the Worker):

- `CANDIDATE_WORD_PROTOCOL = 1`, `MAX_CANDIDATE_WORDS = 4`, `MIN_CANDIDATE_RUNS = 5`, `MIN_CANDIDATE_DAYS = 2`, `CANDIDATE_RETENTION_DAYS = 180`.
- `isCandidateWordShape(word)`: `/^[a-z](?:[a-z]|['-](?=[a-z])){2,23}$/`. Lowercase letters, with a single hyphen or apostrophe allowed between letters, 3–24 characters. Excludes a tiny stoplist (`the`, `and`, `with`, `none`, `unknown`).
- `isKnownArtworkWord(word)`: **the single vocabulary seam for #5883**. It is true when `normalizeArtworkCue(word)` is defined (covers `ARTWORK_CUES` and `CUE_SYNONYMS`), when `normalizeCreatureCue(word).length > 0`, or when the word is a single-word key of the generator alias map. To allow that, move `aliases` out of `generator-demand.ts` into a small exported `GENERATOR_FIELD_ALIASES` in the same package, and have `generator-demand.ts` import it.
- `capitalisedNameTokens(text)`: lowercased tokens that appear capitalised **not** at the start of a sentence, line, heading, list item or bold label (`[.!?:]\s+`, `^`, `#`, `*`, `-`, `>`). Conservative by design: a missed candidate is acceptable, a leaked name is not.
- `extractCandidateWords({ visualCues, title, generatedText, userText }): string[]`
  1. Take only `visualCues` (already lowercased and bounded by `parseVisualCues`). Drop any entry that contains a space.
  2. Keep words that pass `isCandidateWordShape` and are not `isKnownArtworkWord`.
  3. Drop words in `tokens(title)`, `capitalisedNameTokens(each generatedText)` or `tokens(each userText)` (the echo guard).
  4. Deduplicate, keep order, `slice(0, MAX_CANDIDATE_WORDS)`.
- `parseCandidateReport(raw): { type, requestedGenre, words } | null` is used by the Worker. Strict keys `protocol`, `type`, `requestedGenre`, `words`. `protocol === 1`, `type ∈ {npc, monster, location}`, `isDemandGenre(requestedGenre)`, `words` an array of 1–4 strings that each pass `isCandidateWordShape`, else `null`. Then it deduplicates and filters out `isKnownArtworkWord` (version skew: a newer Worker vocabulary silently drops words). A report left with zero words is valid and writes nothing.

### Web client

- `generator-artwork-subjects.ts`: in `captureGenerator`, capture `userText` at begin time. That is every string value, at most two levels deep, of the slug's form object (`forms.npc`, `forms.dndNpc`, and so on, including `campaignContext`). In the returned closure, compute `candidates` only when `output.visualCues?.length`:
  `extractCandidateWords({ visualCues: output.visualCues, title: output.title, generatedText: [output.title, output.summary, output.content, output.lore], userText })`.
  Return `{ genre, subjects, candidates }`. Leave `projectOutput` unchanged: matching still sees the cues.
- `generator-artwork-report.ts`: widen the batch type with `candidates?: string[]`. After the existing `enabled()` check and the v4 sends, call `sendCandidates(batch)` once if `candidates.length` and `artworkGenreForLabel(batch.genre)` resolves. Body:
  `{"protocol":1,"type":"npc","requestedGenre":"fantasy","words":["scarred","hooded"]}`
  The request uses the same `credentials: "omit"`, `referrerPolicy: "no-referrer"` and abort signal. It does not depend on catalogue readiness (`report` currently returns early when `!assets`, so restructure it so candidates still go out). **Single attempt, no retry**, and any response is ignored. Per-run deduplication comes from the existing `runs` WeakSet. Also drop the `!batch.subjects.length` early return when candidates exist.
- `generator-demand-observer.ts`: no change (it passes the batch through).

### Worker

- `apps/workers/oracle-proxy/src/artwork-candidates.ts` (new, about 120 lines), `postArtworkCandidates(request, env, now)`:
  1. Derive the environment from `Origin` using the existing map. Export `environments` from `artwork-demand-v4.ts` instead of duplicating it. Unknown origin: 403.
  2. Return 503 `{retryable:false}` if `ANSWER_AGGREGATES` or `PUBLISH_WRITE_RATE_LIMITER` is missing. Rate limit with `enforcePublishRateLimit(request, env, "/api/artwork-demand/candidates")`. The key becomes `${ip}:candidates` (see `getPublishRateLimitKey` in `rate-limiting.ts`), so it does not consume the demand bucket `${ip}:new`.
  3. Read the body with a 512-byte bound. Generalise `readBounded` in `artwork-demand-v4.ts` to take `maxBytes` and export it. Oversized: 413. `parseCandidateReport` returns null: 400.
  4. Write all words in one statement, `INSERT INTO artwork_candidate_words (word,type,genre,environment,day,run_count) VALUES (?,?,?,?,?,1),… ON CONFLICT(word,type,genre,environment,day) DO UPDATE SET run_count = run_count + 1`. `day` is `now().slice(0,10)` (UTC). Return 200 `{ok:true, protocol:1, accepted:n}`. On a throw: 500 `{retryable:false}`.
- `artwork-demand.ts` `handleArtworkDemandRoute`: add `pathname === "/api/artwork-demand/candidates"`. Run `checkOriginAllowed`, then POST goes to `postArtworkCandidates` and any other method gets 405. **GET is never served publicly.**
- `admin-artwork-candidates.ts` (new; `admin-artwork.ts` is already 445 lines):
  - `GET /api/admin/artwork/candidates?view=open|ignored|added&environment=all|production|staging`
    1. Retention purge: `DELETE FROM artwork_candidate_words WHERE day < ?` (today − 180 days).
    2. Words: `SELECT w.word, SUM(run_count) runs, COUNT(DISTINCT day) days, MIN(day) first_seen, MAX(day) last_seen, d.decision FROM artwork_candidate_words w LEFT JOIN artwork_candidate_word_decisions d USING(word) WHERE <env filter> AND <view filter> GROUP BY w.word HAVING runs >= 5 AND days >= 2 ORDER BY runs DESC, days DESC LIMIT 201`.
    3. Slices for the returned words: `… WHERE word IN (SELECT value FROM json_each(?)) GROUP BY word,type,genre,environment`. A single bound parameter avoids D1's 100-parameter limit.
       Response: `{ protocol:1, threshold:{minRuns:5,minDays:2}, retentionDays:180, items:[{word,runs,days,firstSeenDay,lastSeenDay,decision,slices:[{type,genre,environment,runs}]}], truncated }`. Sub-threshold words never leave SQL.
  - `PUT /api/admin/artwork/candidates/decision` with body `{word, decision: "ignored"|"added"|null}` (≤ 256 bytes, `isCandidateWordShape(word)` else 400). It upserts or deletes in `artwork_candidate_word_decisions`. `appendAuditEntry` writes action `artwork.candidate-ignore` | `artwork.candidate-add` | `artwork.candidate-reset` with target `{kind:"artwork", id:"candidate:<word>"}`, and the response returns `auditFailed` like the other admin artwork handlers.
- `admin-routes.ts` `routeArtwork`: `id === "candidates"` with `rest` `[]` (GET) or `["decision"]` (PUT). The router already enforces `checkAdminAccess`.
- `packages/schema/src/admin-moderation.ts`: add the three actions to `ADMIN_AUDIT_ACTIONS`. Add labels to the action map in `apps/web/src/lib/components/admin/AdminAuditLog.svelte` (it maps `artwork.generate`/`artwork.upload` today).

### D1 migration `apps/workers/oracle-proxy/migrations/0006_artwork_candidate_words.sql`

```sql
-- Aggregate counts of unknown single words from model-reported visual cues (#5885).
-- No identifiers: no IP, session, user, title, prose or timestamp finer than a UTC day.
CREATE TABLE artwork_candidate_words (
  word TEXT NOT NULL CHECK (length(word) BETWEEN 3 AND 24 AND word = lower(word)
                            AND word NOT GLOB '*[^a-z''-]*'),
  type TEXT NOT NULL CHECK (type IN ('npc','monster','location')),
  genre TEXT NOT NULL,
  environment TEXT NOT NULL CHECK (environment IN ('production','staging')),
  day TEXT NOT NULL CHECK (day GLOB '[0-9][0-9][0-9][0-9]-[0-9][0-9]-[0-9][0-9]'),
  run_count INTEGER NOT NULL DEFAULT 1 CHECK (run_count > 0),
  PRIMARY KEY (word, type, genre, environment, day)
);
CREATE INDEX idx_artwork_candidate_day ON artwork_candidate_words (day);
CREATE TABLE artwork_candidate_word_decisions (
  word TEXT PRIMARY KEY,
  decision TEXT NOT NULL CHECK (decision IN ('ignored','added')),
  decided_at TEXT NOT NULL
);
```

Additive only. Older Workers never read these tables. The deploy workflow applies migrations before deploying the Worker (`docs/adventure-artwork-demand.md`, Release step 2).

### Compatibility with the shared Worker

- **No matcher or protocol bump.** The v4 parser rejects unknown keys (`parseArtworkDemandPayload` in `artwork-demand.ts`: `Object.keys(record).some((key) => !keys.includes(key))`). Adding a field to the v4 row would make every demand report from a new client fail on an old Worker. A separate path avoids that, and candidates carry neither `catalogueVersion` nor `matcherVersion`.
- **New client, old Worker** (for example after a Worker rollback): `/api/artwork-demand/candidates` falls through `handleArtworkDemandRoute` and the other handlers to the Oracle fallback in `index.ts`. There `enforceLlmSession` returns 401 (no bearer; `credentials: "omit"`). Without a session secret the request reaches the body check and gets 400 because it has no `contents`. In both cases nothing is written and no model is called. The client ignores the response. A test pins this behaviour (see Test plan).
- **Old client, new Worker**: never calls the path. Production keeps running unchanged until it ships the client.
- **Vocabulary skew**: each side filters with its own `isKnownArtworkWord`. A word the Worker knows is dropped, and one only the client knows is never sent. Neither breaks anything.

### Admin UI

- `apps/web/src/lib/services/admin/artwork-curation.ts`: add `candidates(token, {view, environment})` and `decideCandidate(token, word, decision)` to `ArtworkCurationService` (constructor DI unchanged).
- `apps/web/src/lib/services/admin/artwork-candidates.ts` (new, pure): `CANDIDATE_FACETS` (ancestry, role, presentation, age, place, scene, mood, lighting, weather, time, creature species/family/size/form, synonym-of, no-facet-yet) and `vocabularySnippet(word, facet, synonymOf?)`. It returns the file path and the lines to add. For example, role gives `"scarred"` added to `ARTWORK_CUES` and `NPC_PERSON_CUES` in `packages/adventure-artwork-engine/src/cues.ts`. Weather and time also list `TIME_CUES`. Creature facets target `CREATURE_VISUAL_FACETS` in `creature-cues.ts`. Synonym-of gives a `CUE_SYNONYMS` entry. Every snippet ends with the checklist: tag catalogue assets, bump `ARTWORK_MATCHER_VERSION`, deploy the Worker before the client. **No-facet-yet** (typical for features like "scarred" or "hooded", which have no facet today) produces an issue-text snippet instead.
- `apps/web/src/lib/components/admin/ArtworkCandidateWords.svelte` (new, Svelte 5 runes, under 250 lines):
  - A view switch: Open, Ignored, Added.
  - A table of word, runs, days, last seen, top slices (type · genre · env), and **Art in genre**: the count of public catalogue assets for the word's top type and genre, from the catalogue `ArtworkCuration` already loads. This is the "matching images could plausibly exist" signal.
  - Sort by runs (default) or by Art in genre.
  - Each row has **Add to vocabulary**, which opens an inline facet `<select>`, a read-only `<pre>` snippet, **Copy** through the existing `ClipboardService`, then **Mark as added**. It also has **Ignore**. The Ignored view offers **Restore**.
  - States: an empty state ("No word has reached 5 runs on 2 days yet."), a loading state, an error banner, and a truncated note. Uses semantic tokens (`bg-theme-surface`, `text-theme-text`, `border-theme-border`) and Iconify icons (`icon-[lucide--plus]`, `icon-[lucide--eye-off]`, `icon-[lucide--copy]`, `icon-[lucide--rotate-ccw]`).
- `ArtworkCuration.svelte`: add `["candidates", "Candidate words"]` to the view group and render the component when `view === "candidates"`.

### Privacy review (goes into `docs/adventure-artwork-demand.md`)

| Rule                  | How it holds                                                                                                                                                                                                                                                 |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Model output only     | The extractor's only source is `output.visualCues`. It never reads labels, form values, campaign context or prose. Title and prose are used **only to remove** words.                                                                                        |
| No echoed user text   | Any token from the run's user-typed form strings is removed, even when the model repeated it.                                                                                                                                                                |
| No names              | Title tokens and mid-sentence capitalised tokens in generated text are removed. Only single words; `parseVisualCues` already rejects digits and symbols.                                                                                                     |
| Bounded               | 3–24 characters, at most 4 words per run, one report per run, 512-byte body, per-IP rate limit.                                                                                                                                                              |
| Consent               | The existing `artworkDemandTelemetry` flag (per environment), Global Privacy Control, the origin allowlist and the `webdriver` check, all through the same `enabled()` used by v4.                                                                           |
| No identifiers        | Stored as `(word, type, genre, environment, UTC day, count)`. No IP, user, session, request ID, title or timestamp finer than a day. IPs are used only transiently by the rate limiter.                                                                      |
| k-threshold           | Admin sees a word only after 5 or more runs on 2 or more distinct days, enforced in SQL. No public read path.                                                                                                                                                |
| Retention and purge   | Rows older than 180 days are purged on each Admin read. Manual purge: `bunx wrangler d1 execute codex-answer-aggregates --remote --command "DELETE FROM artwork_candidate_words WHERE word = '…'"` (or the whole table). Decisions hold only reviewed words. |
| Humans add vocabulary | Nothing becomes vocabulary or telemetry vocabulary without a person and a code review.                                                                                                                                                                       |

Residual risk: an offensive word can reach Admin after the threshold. Admin is operator-only, and **Ignore** handles it. A determined actor could push a word over the threshold from several IPs across two days. The impact is limited to an operator seeing the word.

### Decisions and trade-offs

- **Separate endpoint rather than a field on v4.** It is the only option that keeps old Workers accepting new demand reports and needs no version bump. Rate-limit keys stay separate too.
- **Per-day rows** give exact distinct-day counts and simple retention. Per-word counters with `day_count` would undercount when the days fall on different slices.
- **One seam (`isKnownArtworkWord`)**, so #5883 can swap the source without touching callers.
- **Single attempt, no retry.** Losing a candidate count is acceptable, while a replayed report could double-count.
- **Echo guard** goes further than the issue text and favours privacy: if a user types "scarred" and the model repeats it, the word is not collected.

### Failure and edge paths

- Positive: a fantasy NPC with cues `["female","scarred","hooded","long hair"]` and title "Mara Venn" sends `words:["scarred","hooded"]`.
- Negative: flag off, GPC, wrong origin or webdriver means no request. Worker 400, 413, 429, 401 or 5xx is ignored. The generated document is never affected (existing try/catch).
- Edge: no AI (local generator, no `visualCues`) means no request. An unmapped genre (`artworkGenreForLabel` returns null) means no request. Every cue known means no request. An abort before sending means no request. An empty `words` array after Worker filtering is a valid 200 with `accepted:0` and no write.

---

## 3. Tasks

- [ ] **T1 Engine tests (TDD)**: `packages/adventure-artwork-engine/src/candidate-words.test.ts`. Shape (3/24/25 characters, hyphen, apostrophe, `--`, digits, spaces, uppercase); known words (cue, synonym `elderly`, creature `winged`, alias `bartender`); title tokens; capitalised mid-sentence versus sentence-start; echo guard; deduplication and cap of 4; `parseCandidateReport` (extra key, bad protocol, bad genre, 5 words, non-string, known words filtered to empty).
- [ ] **T2 Engine**: `candidate-words.ts`, `GENERATOR_FIELD_ALIASES` extraction (keeps `generator-demand.test.ts` green), index export, `package.json` subpath `./candidate-words`.
- [ ] **T3 Migration and Worker tests**: `apps/workers/oracle-proxy/src/artwork-candidates.test.ts` (node:sqlite plus migrations 0005–0006, same harness as `artwork-demand.test.ts`). Covers 200 with an upsert increment, same day versus next day rows, 403 origin, 400 shape, 413, 429 before write, GET 405, known word dropped, 500 on a write throw. **Compatibility test**: the v4 POST is unchanged, and an Oracle-fallback POST to the path with no route returns 401 or 400 without calling `forwardToGemini`.
- [ ] **T4 Worker**: `0006_artwork_candidate_words.sql`, `artwork-candidates.ts`, the route in `artwork-demand.ts`, and the `environments`/`readBounded(maxBytes)` exports in `artwork-demand-v4.ts`.
- [ ] **T5 Admin Worker tests then code**: extend `apps/workers/oracle-proxy/src/__tests__/admin-artwork.test.ts` (or add `admin-artwork-candidates.test.ts`). Covers the 4/5-run and 1/2-day thresholds, cross-environment sum, view filters, retention purge, decision upsert, reset and invalid word, audit entry, and that `json_each` handles 200 words. Then `admin-artwork-candidates.ts`, `admin-routes.ts` and the schema audit actions.
- [ ] **T6 Web tests then code**: `generator-artwork-subjects.test.ts` (candidates only from `visualCues`; `campaignContext` echo dropped; a label-only word yields none) and `generator-artwork-report.test.ts` (one candidate POST with the exact body; none when `enabled` is false; sent when the catalogue is null; no retry on 429 or 503; an abort sends nothing; the v4 sends are unchanged).
- [ ] **T7 Admin UI tests then code**: `artwork-candidates.test.ts` (snippet per facet, synonym, no-facet) and `ArtworkCandidateWords` cases in `ArtworkCuration.test.ts` (list renders, Ignore calls `decideCandidate`, Add, Copy, Mark as added, empty state, error banner). Then the service methods, the component and the view switch.
- [ ] **T8 Docs**: `docs/adventure-artwork-demand.md` (a "Candidate words (#5885)" contract plus the privacy table), `docs/adventure-artwork-backlog.md` (workflow: review, Add or Ignore, snippet, PR with matcher bump), `docs/adventure-artwork-generators.md` (fix the "names and free text never leave the page" sentence: single model words now can, under the rules above), and `apps/web/src/lib/content/help/admin-artwork-curation.md` (a short "Candidate words" section).
- [ ] **T9 Local review**: run `codex-review` on `git diff origin/staging...HEAD` and `bun scripts/codex-review-stamp.mjs`.
- [ ] **T10 Gate**: the commands below.

## 4. Verification gate

```bash
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun scripts/affected-workspaces.mjs   # type-check worker + artwork engine if listed
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```

## 5. Manual staging validation

1. On a disposable local D1, run `bunx wrangler d1 migrations apply codex-answer-aggregates --local` in `apps/workers/oracle-proxy` and confirm both tables exist.
2. After the Worker deploys (migrations first), check the staging flags with `GET /api/flags?env=staging`. Do not change them.
3. On staging `/generators/npc` with AI on, generate until the model's cues include an unknown word. In DevTools, confirm one POST to `/api/artwork-demand/candidates` with only `protocol,type,requestedGenre,words`, no cookies and no referrer, and that the v4 POSTs still return 200.
4. Type the same word into the campaign context and regenerate. That word must not appear in `words`.
5. Turn on GPC (or use a browser that sends it) and regenerate. No candidate POST.
6. In Admin → Vaults → Artwork → Candidate words, confirm the word is **absent** below the threshold. Seed only the **local** D1 to cross 5 runs on 2 days and confirm it appears there. Do not seed staging or production.
7. Ignore it, confirm it moves to Ignored and that the audit log has an entry. Restore it. Run Add, choose a facet, copy and check the snippet.
8. Test old-Worker behaviour on a local Worker built from `origin/staging` before this change: the POST gets 401 or 400 and no table is touched.

## 6. Open questions: decided by the owner

1. **Interim "Add to vocabulary"**: decided. A copyable snippet plus **Mark as added** is enough for #5885. "Appears in the vocabulary in one flow" moves to #5884.
2. **Threshold**: decided. 5 runs on 2 or more distinct UTC days. Admin shows all environments by default, with an environment filter and an environment column.
3. **Retention**: decided. No scheduled purge job now: purge on Admin read plus the documented manual purge command. **Follow-up:** add a scheduled (cron trigger) purge so data expires even when nobody opens Admin.
4. **Echo guard**: decided. Keep the strict rule: a word that also appears in user-typed form input is not collected.
5. **Flag**: decided. Reuse `artworkDemandTelemetry`.
6. **Privacy policy**: decided. Add a short, plain paragraph covering anonymous artwork demand counts and candidate words (what is collected, what is never collected, the opt-outs). The policy text lives in `apps/web/static/PRIVACY.md`, which `/privacy` renders; it already had an artwork-counts bullet, so the candidate-words bullet was added beside it and its Do Not Track claim was corrected.
