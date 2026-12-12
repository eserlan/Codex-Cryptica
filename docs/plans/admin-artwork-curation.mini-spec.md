# Admin Artwork Curation Mini-Spec

Builds on the operator console (`docs/plans/admin-world-console.mini-spec.md`).

## 1. Specification (What & Why)

### Problem Statement

Adventure artwork demand is already recorded in D1 (`artwork_cue_demand`), and `buildArtworkBacklog` already turns it into ranked briefs, but only as a CLI over a hand-exported JSON file with decisions kept in a local file. Generating, encoding, uploading and registering an approved image is a manual multi-tool routine (`.agent/skills/adventure-artwork/SKILL.md`). This adds an **Artwork** tab to `/admin/vaults` that shows the proposals, keeps review decisions, generates an image with gpt-image-1 for an approved brief, encodes the two catalogue variants in the browser, uploads them to R2 and hands back the `assets.codexcryptica.com` links plus a ready-to-paste `seed.ts` entry.

### Scope & Boundaries

- **In Scope**:
  - Admin route that returns every `artwork_cue_demand` and `artwork_cue_demand_v4` row (bounded, with totals over all rows) in the public v4 export shape, so the browser can run `buildArtworkBacklog` and the #5868 unmet-demand ranking against the bundled seed catalogue.
  - Proposal list: type, genre, archetype, action (generate / vary / defer), coverable and remaining observations, distinct signatures, last seen, rationale, existing same-archetype assets. Filters by type and genre.
  - Review decisions (`pending`, `approved`, `deferred`, `rejected`) saved through the worker in R2 (`admin/artwork-curation/reviews.json`) and fed back into `buildArtworkBacklog`.
  - **Generate** for a proposal: an editable prompt prefilled in the house format from the skill (portrait or 16:9 wording by type) plus the engine's brief; quality `medium` or `high` (default `high`); the worker calls OpenAI `gpt-image-1` with `OPENAI_API_KEY` and returns the image. Each generation is recorded in the audit log.
  - In-browser encoding of `display` and `preview` WebP variants: centre cover crop to the catalogue sizes (portrait 768×1024 / 240×320 for `npc` and `monster`; landscape 1280×720 / 320×180 otherwise), lowering quality until each fits its byte budget (display 256 KB portrait / 384 KB landscape, preview 32 KB).
  - **Publish**: uploads both variants to `adventure-artwork/<id>-<variant>-<sha12>.webp`. The worker re-checks WebP magic, dimensions and byte budget and computes the SHA-256 itself. The id is suggested as the next free `<prefix>-<genre>-<archetype>-NN` against the seed and editable.
  - After publish: both `assets.codexcryptica.com` links, and a `seed.ts` entry (variants, cues from the proposal, `origin: "team-generated-ai"`, provenance with model `gpt-image-1` and the exact prompt, review block) validated with `parseCatalogue` before it is shown, with a copy button.
  - Audit log actions `artwork.generate` and `artwork.upload` (target kind `artwork`).
- **Out of Scope**:
  - Editing `seed.ts`, committing, or opening a PR. Registration stays a reviewed code change.
  - Other image models. Image-to-image variation of an existing asset.
  - Storing unpublished generations anywhere: a generated image lives only in the page until it is published or discarded.
  - Deleting or replacing published artwork.
  - Changing the matcher, vocabulary or demand telemetry.

### Acceptance Criteria

- [ ] The Artwork tab lists the proposals `buildArtworkBacklog` produces from live D1 rows with the seed catalogue, with the catalogue and matcher versions shown; with no generation-ready proposal it says so plainly.
- [ ] Setting a proposal to approved/deferred/rejected persists across reloads and devices and changes the list's ordering exactly as the CLI's `--reviews` does.
- [ ] **Generate** is offered only for approved `generate`/`vary` proposals; the prompt is editable; while generating, the button is disabled and a second click does nothing; a failure (OpenAI error, missing key, timeout) shows the worker's message and leaves the proposal unchanged.
- [ ] The generated image shows beside its encoded preview and display variants with their byte sizes; a browser that cannot encode WebP gets a clear message and no upload is possible.
- [ ] **Publish** uploads both variants; the worker rejects a body that is not WebP, has the wrong dimensions, exceeds the budget, or has an invalid id, without writing anything. Re-publishing identical bytes is idempotent.
- [ ] After publish the page shows both public links (opening the real files) and a `seed.ts` entry that passes `parseCatalogue`, with a copy button.
- [ ] Every new route answers 404 without the admin token; generation and upload each write an audit entry that holds no image data and no API key.
- [ ] Nothing in the generated or uploaded image path writes to the catalogue, D1 or any file other than the two variant objects and the audit entry.

---

## 2. Technical Plan (How & Where)

### Architecture & Touchpoints

- **Affected Packages / Files**:
  - `packages/schema/src/admin-artwork.ts` _(new)_: the shared contract: review states and map schema, variant sizes and budgets, catalogue id pattern, orientation by id, generate request schema. The engine re-exports the review states from here, so there is one definition. Workers may import only schema and the artwork public contract (`.fallowrc.json` boundaries).
  - `packages/adventure-artwork-engine/package.json`: export `./curation` (`buildArtworkBacklog`, `parseCurationReviews`, `readyArtworkCatalogue`, `parseDemandReplayExport`) for the web console.
  - `packages/schema/src/admin-moderation.ts`: actions `artwork.generate`, `artwork.upload`; target kind `artwork`.
  - `apps/workers/oracle-proxy/src/admin-artwork.ts` _(new)_: `GET /api/admin/artwork/demand`, `GET`/`PUT /api/admin/artwork/reviews`, `POST /api/admin/artwork/generate`, `PUT /api/admin/artwork/assets/{id}/{variant}`.
  - `apps/workers/oracle-proxy/src/webp-dimensions.ts` _(new)_: dimensions from a WebP header (`VP8 `, `VP8L`, `VP8X`).
  - `apps/workers/oracle-proxy/src/artwork-demand-query.ts`: export the row mapper so the admin route returns the same shape.
  - `apps/workers/oracle-proxy/src/admin-routes.ts`: route `artwork/*`.
  - `apps/web/src/lib/services/admin/artwork-curation.ts` _(new)_: client for the routes, house prompt builder, next-free-id, seed-entry builder.
  - `apps/web/src/lib/services/admin/webp-variants.ts` _(new)_: canvas crop + WebP encode within budget, SHA-256.
  - `apps/web/src/lib/components/admin/ArtworkCuration.svelte`, `ArtworkProposalCard.svelte`, `ArtworkStudio.svelte` _(new)_; one more tab in `VaultInventory.svelte`.
- **Data Contracts & State Flow**:
  - Demand: `{ items: DemandRow[], truncated }`, capped at 5,000 rows, `ORDER BY hit_count DESC`.
  - Reviews: `Record<proposalKey, CurationReviewState>`, validated with `parseCurationReviews` on both read and write.
  - Generate: request `{ prompt (≤ 4000 chars), orientation: "portrait" | "landscape", quality: "medium" | "high", proposalKey }` → `{ image: base64 PNG, model: "gpt-image-1" }`. Sizes 1024×1536 / 1536×1024.
  - Upload: `PUT` raw `image/webp` body; id `^(npc|loc|scene|atmo|monster)-[a-z0-9]+(-[a-z0-9]+)*-\d{2}$`, variant `preview|display`, orientation from the id prefix → `{ url, key, sha256, bytes, width, height, existed }`.
  - Web state: Svelte 5 runes in components; generated image and variants held in memory only.
- **UI & Design Tokens**: same full-strength tokens as the console (`text-theme-text`, `border-theme-text`, dashed disabled borders); icons `icon-[lucide--image]` (tab), `icon-[lucide--sparkles]` (generate), `icon-[lucide--upload]` (publish), `icon-[lucide--copy]`, `icon-[lucide--external-link]`.

### Key Technical Decisions & Tradeoffs

- **Proposals computed in the browser.** The engine and seed already ship in the web build; the worker only serves rows. This keeps the worker free of the catalogue and its version, and the page shows exactly what the CLI would.
- **Encoding in the browser, validation in the worker.** Workers cannot run ffmpeg; the canvas can crop and encode WebP. The worker does not trust the page: it parses the WebP header, checks dimensions and budget, and computes the hash that names the file.
- **Content-addressed keys** make a re-publish of identical bytes a no-op and never overwrite a different image.
- **No candidate storage.** An unpublished generation is discarded with the page; nothing private or unreviewed is written to the public bucket.
- **Reviews under `admin/`** in the shared bucket. They hold only anonymous proposal keys, so public readability through the asset domain exposes nothing sensitive.

### Failure, Edge & Cancellation Paths

- **Positive / Expected Path**: proposals load → approve → generate → variants shown → publish → links and seed entry.
- **Negative / Error Path**: D1 unavailable (500 with message); no `OPENAI_API_KEY` (503 "Image generation is not configured"); OpenAI error (502 with its message, no key echoed); OpenAI slower than 180 s (504); invalid prompt (400); upload validation failure (400, nothing written); browser without WebP encoding (message, publish disabled); audit write failure (`auditFailed` warning, action kept).
- **Cancellation / Edge Case**: closing the studio aborts generation and drops the image; double-click guards on generate and publish; zero proposals; `monster` proposals use portrait sizes; a suggested id already in the seed is skipped; catalogue at its 200-asset cap is called out on the seed entry.

---

## 3. Tasks & Execution Sequence (When)

- [x] **Task 1: Schema + engine export** — audit actions and kind; `./curation` export.
- [x] **Task 2: Worker routes (TDD)** — demand, reviews, generate (stubbed OpenAI fetch), upload with WebP validation; 404 without token; audit entries.
- [x] **Task 3: Web services (TDD)** — client paths and bearer; house prompt; next free id; seed entry passes `parseCatalogue`; budget search in the encoder.
- [x] **Task 4: UI** — Artwork tab, proposal cards with review controls, studio with generate/variants/publish/result.
- [x] **Task 5: Edge cases** — guards, abort on close, no-WebP message, errors.
- [x] **Task 6: Local Review (`codex-review`)** and **Task 7: Verification Gate**.

## 4. Verification Gate

```bash
bun run test:changed
bun run lint:changed
cd apps/web && bunx svelte-check --tsconfig ./tsconfig.json --threshold error
bun run fallow:audit
bun scripts/codex-review-stamp.mjs
```
