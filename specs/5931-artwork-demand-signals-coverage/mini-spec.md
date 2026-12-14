# Artwork Demand Signals Coverage Mini-Spec (#5931)

## 1. Specification (What & Why)

### Acceptance Criteria

- [x] AI responses from public `creature`, `settlement`, `dungeon` (one-pass + staged), `social-hub`, `tavern`, and `ship` generators include validated `visualCues` (up to 8 deduplicated lowercase 1–2 word cues, <= 24 chars), while local fallbacks and vault saves omit them.
- [x] In-app campaign generators do **not** emit artwork demand signals or candidate-word telemetry, preserving Codex Cryptica's privacy boundary for user campaign vaults.
- [x] `extractCandidateWords()` normalises valid multi-word visual concepts (e.g. `"plague doctor"` -> `"plague-doctor"`) within `SHAPE` (`3..24` chars, `[a-z'-]`), rejects any cue if the phrase or any `-`/`'` sub-token matches `title`, mid-sentence capitalised `generatedText`, `userText`, or known artwork words/synonyms.
- [x] `ArtworkDemandReporter` blocks reporting (and suspends queued retryable requests) when `navigator.globalPrivacyControl` is truthy or `navigator.webdriver` is `true`, and allows DI override in tests.
- [x] `generatorDemand()` preserves `moodCues` and `timeCues` in `knownCues` for `location` and `npc` subjects (and avoids `monster` live-vs-replay mismatch), so `replayArtworkDemand()` reproduces `partial` instead of misclassifying as `exact`.
- [x] Automated tests cover happy paths, GPC/`webdriver` opt-outs, proper-noun/user-text blocklisting, malformed inputs, and a real cross-layer public-generator Worker SQLite D1 contract test (`generator-artwork-contract.test.ts`).

## 2. Technical Plan

- `packages/generator-engine`:
  - Extract `packages/generator-engine/src/visual-cues-field.ts` (`MAX_VISUAL_CUES = 8`, `parseVisualCues`, `visualCuesField`) from `public-npc.ts`.
  - Emit `...visualCuesField(...)` + prompt guidance in public `public-creature.ts`, `public-settlement.ts`, `public-dungeon.ts` (and staged `dungeon-stage-prompts.ts`, `dungeon-stage-assembly.ts`, `dungeon-stage-coherence.ts`), `public-social-hub.ts` (social hub + tavern), and `public-ship.ts`. Leave in-app campaign generator flows untelemetered.
- `packages/adventure-artwork-engine`:
  - `candidate-words.ts`: normalise spaced multi-word phrases (`"plague doctor"` -> `"plague-doctor"`), check `isKnownArtworkWord` on spaced & hyphenated forms, validate `SHAPE`, and reject if full string or any `-`/`'` sub-token is in `blocked`.
  - `generator-demand.ts`: resolve genre via `artworkGenreForTheme` + `isArtworkGenre`, include `...query.moodCues, ...query.timeCues` in `assessedSlot()`, and clear `moodCues`/`timeCues` for `type === "monster"` in `project()` (aligned with `classifiedPublicCues`).
  - `demand-payload.ts`: optionally support `moodCues`/`timeCues` on `ReportSlot`.
- `apps/web`:
  - `artwork-demand-reporter.ts`: add `isAllowed?: () => boolean` defaulting to `typeof navigator === "undefined" || (!navigator.webdriver && !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl)`, suspending and returning `null` in `reportingUrl()` and guarding `send()`.
  - `generator-artwork-report.ts`: resolve `requestedGenre` via `artworkGenreForTheme` + `isArtworkGenre` in `reportCandidates()`.
  - `apps/web/src/lib/components/seo/generator-artwork-contract.test.ts`: real cross-layer test covering public parsers -> `captureGenerator` -> `GeneratorArtworkReporter` -> Worker `handleArtworkDemandRoute` + in-memory SQLite D1 -> `replayArtworkDemand` parity + opt-out guard.
- Docs: update `docs/adventure-artwork-demand.md` and `docs/adventure-artwork-generators.md` (preserving slug table order expected by `generator-artwork-subjects.test.ts`), explicitly noting that in-app campaign generators do NOT emit telemetry.
