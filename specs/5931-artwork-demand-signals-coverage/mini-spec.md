# Artwork Demand Signals Coverage Mini-Spec (#5931)

## 1. Specification (What & Why)

### Acceptance Criteria

- [ ] AI responses from public and in-app `creature`, `settlement`, `dungeon` (one-pass + staged), `social-hub`, `tavern`, and `ship` generators include validated `visualCues` (up to 8 deduplicated lowercase 1–2 word cues, <= 24 chars), while local fallbacks and vault saves omit them.
- [ ] `extractCandidateWords()` normalises valid multi-word visual concepts (e.g. `"plague doctor"` -> `"plague-doctor"`) within `SHAPE` (`3..24` chars, `[a-z'-]`), rejects any cue if the phrase or any `-`/`'` sub-token matches `title`, mid-sentence capitalised `generatedText`, `userText` (including campaign instructions, all string options, and vault context titles), or known artwork words/synonyms.
- [ ] In-app campaign generators (`npc`, `settlement`, `creature`, `dungeon`, `ship`, `villain`, `business`) emit privacy-safe demand payloads and candidate words upon generation completion (never on `restoreDraft`, never on cancelled runs), with `origin: "public-generator"`, `signalKind: "generated"`, and zero user free-text or vault entity names transmitted.
- [ ] `ArtworkDemandReporter` blocks reporting (and suspends queued retryable requests) when `navigator.globalPrivacyControl` is truthy or `navigator.webdriver` is `true`, and allows DI override in tests.
- [ ] `generatorDemand()` preserves `moodCues` and `timeCues` in `knownCues` for `location` and `npc` subjects (and avoids `monster` live-vs-replay mismatch), so `replayArtworkDemand()` reproduces `partial` instead of misclassifying as `exact`.
- [ ] Automated tests cover happy paths, GPC/`webdriver` opt-outs, user-text/vault-title blocklisting, cancellation, malformed inputs, and a real cross-layer Worker SQLite D1 contract test.

## 2. Technical Plan

- `packages/generator-engine`:
  - Extract `packages/generator-engine/src/visual-cues-field.ts` (`MAX_VISUAL_CUES = 8`, `parseVisualCues`, `visualCuesField`) from `public-npc.ts`.
  - Emit `...visualCuesField(...)` + prompt guidance in `public-creature.ts`, `public-settlement.ts`, `public-dungeon.ts` (and staged `dungeon-stage-prompts.ts`, `dungeon-stage-assembly.ts`, `dungeon-stage-coherence.ts`, `dungeon-staged-types.ts`), `public-social-hub.ts` (social hub + tavern), and `public-ship.ts`.
  - Carry transient `visualCues?: string[]` through `campaign-generator-types.ts`, `campaign-generator-output-parsing.ts`, `campaign-generator-registry.ts` (`optionalOutputFields` + visual prompts), `campaign-generator-service-core.ts` (`normalizeDungeonOutput`), `campaign-staged-generation.ts`, and `public-generator-adapters.ts` (`toPublic`). Never persist `visualCues` to vault frontmatter/labels.
- `packages/adventure-artwork-engine`:
  - `candidate-words.ts`: normalise spaced multi-word phrases (`"plague doctor"` -> `"plague-doctor"`), check `isKnownArtworkWord` on spaced & hyphenated forms, validate `SHAPE`, and reject if full string or any `-`/`'` sub-token is in `blocked`.
  - `generator-demand.ts`: resolve genre via `artworkGenreForTheme` + `isArtworkGenre`, include `...query.moodCues, ...query.timeCues` in `assessedSlot()`, and clear `moodCues`/`timeCues` for `type === "monster"` in `project()` (aligned with `classifiedPublicCues`).
  - `demand-payload.ts`: optionally support `moodCues`/`timeCues` on `ReportSlot`.
- `apps/web`:
  - `artwork-demand-reporter.ts`: add `isAllowed?: () => boolean` defaulting to `typeof navigator === "undefined" || (!navigator.webdriver && !(navigator as Navigator & { globalPrivacyControl?: boolean }).globalPrivacyControl)`, suspending and returning `null` in `reportingUrl()` and guarding `send()`.
  - `generator-artwork-report.ts`: resolve `requestedGenre` via `artworkGenreForTheme` + `isArtworkGenre` in `reportCandidates()`.
  - Create `apps/web/src/lib/components/generators/campaign-artwork-report.ts` (`captureCampaignGeneration`, `reportCampaignArtworkDemand`) with strict finite `select`/`radio` allowlists and vault/instruction/options `userText` blocklist, wired into `campaign-generation.svelte.ts` via Constructor DI with `AbortController.signal` (never on `restoreDraft`).
- Docs: update `docs/adventure-artwork-demand.md` and `docs/adventure-artwork-generators.md` (preserve slug table order expected by `generator-artwork-subjects.test.ts`).
