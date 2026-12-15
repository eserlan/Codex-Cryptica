# Non-NPC Artwork Studio AI Prompt Enhancement (#5983) Mini-Spec

## 1. Specification (What & Why)

### Problem Statement

In Admin Artwork Studio, `npc` seeds receive rich LLM-authored image prompts via `#5975`, whereas `monster`, `location`, `scene`, and `atmosphere` seeds still use only the static one-line `housePrompt()` template. Operators need a lightweight way to author cohesive, richly detailed visual prompts for non-NPC artwork both on demand (before image generation) and automatically during 2-click generation, without adding NPC identity-facet or diversity machinery and without ever overwriting manual prompt edits.

### Scope & Boundaries

- **In Scope**:
  - Strict Zod request/metadata contracts in `packages/schema` for non-NPC prompt enhancement (`monster`, `location`, `scene`, `atmosphere`).
  - Worker endpoint `POST /api/admin/artwork/prompt` and optional inline `promptCandidate` / `promptMeta` support on `POST /api/admin/artwork/generate` reusing `oracle-proxy`'s `createProviderResolver` (`luna-fast` primary, `gemini-flash-lite` fallback), timeout/abort handling, CORS, admin auth, rate limiting, and metadata-only audit logging.
  - Explicit **Enhance with AI** button and loading/cancel UX in `ArtworkStudioPromptCard.svelte` when `type !== "npc"`, plus auto-enhancement on `generate` when `type !== "npc"` and `!promptDirty`.
  - Unit and real CORS/D1/R2 cross-layer contract tests across schema, worker, services, and UI.
- **Out of Scope**:
  - Any changes to the NPC visual identity or diversity enrichment pipeline (`#5955`, `#5975`), `/api/admin/artwork/identity`, or `ArtworkStudioIdentityDrawer.svelte`.
  - Any D1 schema migrations or additions to `OpenCatalogueAssetSchema`.
  - Collection-level diversity summaries or multi-turn visual-identity state for monsters/environments.

### Acceptance Criteria

- [ ] When `type !== "npc"`, `ArtworkStudioPromptCard` displays an **Enhance with AI** button (with `"Enhancing…"` loading state and Cancel support); when `type === "npc"`, the button is hidden and NPC identity behaviour is unchanged.
- [ ] Clicking **Enhance with AI** calls `POST /api/admin/artwork/prompt`, updates the prompt textarea on `"ready"` without setting `promptDirty` to `true` when not manually edited (and refines `currentPrompt` when already manually edited), and surfaces a non-blocking status notice while keeping the existing prompt untouched on `"fallback"` or network/timeout error.
- [ ] Clicking **Generate Image** when `type !== "npc"`, `!promptDirty`, and no prior enhancement/fallback is recorded attaches `promptCandidate` to `POST /api/admin/artwork/generate`; the Worker enhances inline in the same round trip before calling `gpt-image-2`, returns `{ image, model, prompt, promptMeta }`, updates the Studio prompt textarea (`promptDirty` remains `false`), and subsequent **Regenerate Image** skips redundant LLM calls by sending `promptMeta`.
- [ ] Manual edits (`promptDirty === true` -> `promptEdited: true`) and cloned asset prompts are sent verbatim to `gpt-image-2` with zero LLM calls during `generate`, and inline LLM failures/timeouts during `generate` fall back cleanly to `housePrompt()` without blocking image generation.
- [ ] `monster` prompts specify painterly 3:4 vertical portrait framing with a clear full-body silhouette, rich anatomy, surface textures, action/stance, lair/ground anchor, and lighting; `location`, `scene`, and `atmosphere` prompts specify 16:9 wide composition with environment/tableau/mood depth; all omit excluded motifs and end with `No text, watermarks, borders or UI.` with zero NPC identity-facet/diversity boilerplate.
- [ ] Schema, worker, UI, and real cross-layer contract tests pass under impacted-only validation gates, with every touched source module kept below 500 lines (Constitution XIV).

## 2. Technical Plan (How & Where)

- `packages/schema/src/admin-artwork.ts`:
  - Export `NON_NPC_ARTWORK_TYPES = ["monster", "location", "scene", "atmosphere"] as const`, `NonNpcArtworkType`, `NON_NPC_PROMPT_VERSION = 1 as const`, `NON_NPC_PROMPT_MIN_CHARS = 100`, `NON_NPC_PROMPT_MAX_CHARS = 1500`.
  - Add strict `NonNpcPromptCandidateSchema`, `ArtworkPromptEnhanceRequestSchema`, `AdminArtworkPromptMetaSchema`.
  - Extend `ArtworkGenerateRequestSchema` with optional `promptCandidate` and `promptMeta`, plus `.superRefine` rejecting `npcCandidate` or `visualIdentity` alongside `promptCandidate`.
- `packages/schema/src/admin-moderation.ts` & `apps/web/src/lib/components/admin/AdminAuditLog.svelte`:
  - Add `"artwork.prompt"` to `ADMIN_AUDIT_ACTIONS` and `"Enhanced artwork prompt"` to `actionLabels`.
- `apps/workers/oracle-proxy/src/llm/types.ts` & `apps/workers/oracle-proxy/src/llm/registry.ts`:
  - Add `"artwork-prompt"` to `LlmOperation` and `OPERATION_DEFAULTS` (`context: "admin"`, `defaultModelKey: "luna-fast"`, `fallbackModelKey: "gemini-flash-lite"`, `reasoningEffort: "low"`), keeping it server-internal.
- `apps/workers/oracle-proxy/src/admin-artwork-prompt.ts` (new, <300 lines):
  - `PROMPT_ENHANCE_TIMEOUT_MS = 20_000`, `PROMPT_ENHANCE_PRIMARY_TIMEOUT_MS = 13_000`, `MAX_PROMPT_ENHANCE_BODY_BYTES = 12 * 1024`, `MAX_PROMPT_ENHANCE_ATTEMPTS = 2`, `NON_NPC_PROMPT_JSON_SCHEMA`.
  - Export `buildNonNpcPromptMessages`, `validateEnhancedNonNpcPrompt`, `enhanceNonNpcPrompt`, `resolveGeneratePrompt`, `handleAdminArtworkPrompt`.
- `apps/workers/oracle-proxy/src/admin-routes.ts` & `apps/workers/oracle-proxy/src/admin-artwork.ts`:
  - Wire `POST /api/admin/artwork/prompt` in `admin-routes.ts`, and inline `resolveGeneratePrompt` in `handleAdminArtworkGenerate`.
- `apps/web/src/lib/services/admin/artwork-studio-publish.ts` (new extraction) & `artwork-studio.ts` & `artwork-studio-flow.ts`:
  - Extract publish helpers to keep `artwork-studio.ts` <500 lines; add `enhancePrompt`, `buildNonNpcPromptCandidate`, `runStudioPromptEnhancement`, `buildStudioGenerationArgs`.
- `apps/web/src/lib/components/admin/ArtworkStudioPromptCard.svelte` & `ArtworkStudioView.svelte`:
  - Add **Enhance with AI** (`icon-[lucide--wand-sparkles]`, loading `"Enhancing…"`, Cancel) for `type !== "npc"`, state wiring, `promptDirty` preservation, and `promptMeta` reuse on Regenerate.
- Tests:
  - Schema tests (`admin-artwork.test.ts`, `admin-moderation.test.ts`, `registry.test.ts`)
  - Worker tests (`admin-artwork-prompt.test.ts`, `admin-artwork.test.ts`)
  - UI tests (`ArtworkCuration.test.ts`)
  - Real cross-layer contract test (`artwork-prompt.contract.test.ts`)
