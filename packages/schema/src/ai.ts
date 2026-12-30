import type {
  ArtDirectionBrief,
  ImagePromptEnrichmentMode,
  ImagePromptFallbackReason,
  ThemeResolutionSource,
} from "./art-direction-brief";
import type { StatureId, StatureSource } from "./art-direction-stature";
import type { Entity } from "./entity";

export type { ImagePromptEnrichmentMode, ImagePromptFallbackReason };

export const TIER_MODES = {
  lite: "gemini-3.5-flash-lite",
  advanced: "gemini-3-flash-preview",
};

export interface VaultMinimal {
  id?: string;
  entities: Record<string, Entity>;
  allEntities?: Entity[];
  selectedEntityId: string | null;
  inboundConnections: Record<string, any>;
  defaultVisibility: "visible" | "hidden";
  isGuest: boolean;
  activeVaultId?: string;
  loadEntityContent?: (
    id: string,
  ) => Promise<void | { content?: string; lore?: string }>;
  titleAliasIndex?: Map<string, string>;
  allTitlesString?: string;
}

export interface ChatHistoryMessage {
  role: "user" | "assistant" | "system";
  content: string;
}

export interface TextGenerationMetadata {
  usage?: {
    promptTokens?: number | null;
    candidatesTokens?: number | null;
    totalTokens?: number | null;
  } | null;
}

export interface PlotAnalysisEntity {
  entity: Entity;
  connectionType: string;
  label?: string;
  direction: "inbound" | "outbound";
}

export interface RelatedEntityContext {
  id: string;
  title: string;
  type: string;
  relation?: string;
  summary: string;
}

/** A single retrieved lore record, used for Interactions API delta tracking. */
export interface LoreContextEntry {
  /** Entity id, or a synthetic id such as `__style__`. */
  id: string;
  /** The text block to send to the model (may include a stable header). */
  snippet: string;
  /** Hash of entity.content (always-hydrated short field) + connection context. */
  hash: string;
}

export interface ContextRetrievalService {
  retrieveContext(
    query: string,
    excludeTitles: Set<string>,
    vault: VaultMinimal,
    lastEntityId?: string,
    isImage?: boolean,
    options?: { pinnedEntityIds?: string[]; focusEntityIds?: string[] },
  ): Promise<{
    content: string;
    primaryEntityId?: string;
    sourceIds: string[];
    /**
     * Per-record lore entries (entity id + sent snippet + stable-body hash) used
     * by the Interactions API flow to send only new/changed lore. Optional so
     * non-delta callers can ignore it.
     */
    entries?: LoreContextEntry[];
    activeStyleTitle?: string;
    /** No reliable match this turn; do not treat unrelated records as evidence. */
    noRelevantMatch?: boolean;
  }>;
  getConsolidatedContext(
    entity: Entity,
    options?: { isGuest?: boolean },
  ): string;
  buildEntityImageContext?(
    entityId: string,
    vault: VaultMinimal,
    options?: BuildEntityImageContextOptions,
  ): Promise<ImageEntityContext>;
}

export interface BuildEntityImageContextOptions {
  /** Explicit opt-in for GM-only/lore-aware flows; defaults to false. */
  includeGmLore?: boolean;
  /** Maximum characters for bounded 1-hop linked context (default 4000). */
  maxLinkedChars?: number;
}

export interface ImageEntityContext {
  entityId: string;
  title: string;
  entityType: string;
  categoryId?: string;
  labels: string[];
  aliases: string[];
  /** Full public primary subject body (independent of activeId, draft status, or 10k chat cap). */
  primarySubjectText: string;
  /** Bounded 1-hop public neighbours + active vault style note (<= 4000 chars). */
  linkedContextText: string;
  activeStyleTitle?: string;
  sourceIds: string[];
  /** Proper names (entity title, aliases, linked titles) kept out of provider prompt. */
  forbiddenNames: string[];
  /**
   * The subject's own GM notes, bounded. Set only for the vault owner. The
   * author may let them tint mood and small details, never the subject.
   */
  gmBackgroundText?: string;
  /**
   * In-memory names found in lore, GM-only sections and hidden links. Used only
   * to check the authored prompt; never persisted.
   */
  omittedSecretTokens: string[];
  /** Concise descriptive subject extracted from public facts for deterministic fallback. */
  groundedFallbackSubject: string;
  hasUsableContext: boolean;
}

export interface TextGenerationToolTurnRequest {
  apiKey: string;
  messages: Array<{
    role: "user" | "assistant";
    content: string;
    parts?: unknown[];
  }>;
  systemInstruction?: string;
  modelName: string;
  tools?: unknown[];
  signal?: AbortSignal;
  demoMode?: boolean;
  categories?: string[];
  guestMode?: boolean;
}

export interface TextGenerationService {
  generateToolTurn?(request: TextGenerationToolTurnRequest): Promise<{
    text?: string;
    functionCalls?: Array<{ name: string; args?: Record<string, unknown> }>;
  }>;
  /**
   * Forgets the server-side Interactions API state for a conversation, so the
   * next turn starts fresh and re-sends full lore. Optional: stateless
   * implementations have nothing to forget.
   */
  resetConversation?(conversationId: string): void | Promise<void>;
  expandQuery(
    apiKey: string,
    query: string,
    history: ChatHistoryMessage[],
  ): Promise<string>;
  distillContext?(
    apiKey: string,
    context: string,
    modelName: string,
  ): Promise<string>;
  generateResponse(
    apiKey: string,
    query: string,
    history: ChatHistoryMessage[],
    context: string,
    modelName: string,
    onUpdate: (partial: string) => void,
    demoMode?: boolean,
    categories?: string[],
    options?: {
      requestId?: string;
      vaultId?: string;
      existingEntities?: Entity[];
      systemInstructionOverride?: string;
      /**
       * Per-record lore for the Interactions API delta flow. When present (and
       * running through the proxy), only new/changed records are sent; the rest
       * are retained server-side via `previous_interaction_id`.
       */
      loreEntries?: LoreContextEntry[];
      /** Stable key identifying the conversation for interaction state. */
      conversationId?: string;
      /**
       * Whether the Interactions API path is enabled. Must be passed explicitly
       * because text generation runs in a Web Worker with its own module scope —
       * a main-thread module-global flag would never reach it.
       */
      interactionsEnabled?: boolean;
      /** Guest snapshot view: read-only system prompt, no invention/retcon. */
      guestMode?: boolean;
    },
  ): Promise<void | TextGenerationMetadata>;
  generateMergeProposal(
    apiKey: string,
    modelName: string,
    target: Entity,
    sources: Entity[],
    options?: { isGuest?: boolean },
  ): Promise<{ body: string; lore?: string }>;
  reviseEntityUpdate?(
    apiKey: string,
    modelName: string,
    entity: Entity,
    incoming: {
      chronicle: string;
      lore: string;
    },
    relatedEntities?: RelatedEntityContext[],
    categories?: { id: string; label?: string; description?: string }[],
    options?: {
      isGuest?: boolean;
      source?: string;
      instructions?: string;
      priority?: "instructions-first" | "incoming-first" | "preserve-existing";
      themeId?: string;
      /**
       * The lore template to steer the revision toward, already resolved on the
       * main thread. Required for vault templates to reach the worker, which has
       * its own module scope (like `interactionsEnabled`). "" means a blank
       * template, so no structure is imposed; undefined falls back to the
       * built-in template for the entity type.
       */
      loreTemplate?: string;
      interactionsEnabled?: boolean;
    },
  ): Promise<{
    content: string;
    lore: string;
    categoryId?: string;
  }>;
  generatePlotAnalysis(
    apiKey: string,
    modelName: string,
    subject: Entity,
    connectedEntities: PlotAnalysisEntity[],
    userQuery: string,
    options?: { isGuest?: boolean },
  ): Promise<string>;
  generateStructuredEntity?(
    apiKey: string,
    query: string,
    context: string,
    modelName: string,
    onUpdate: (partial: string) => void,
    categories?: string[],
  ): Promise<void>;
  generateRelatedEntity?(
    apiKey: string,
    modelName: string,
    sourceEntity: {
      title: string;
      type: string;
      content?: string;
      lore?: string;
    },
    targetType: string,
    relationship: string,
    customInstructions?: string,
    connectedEntities?: ConnectedEntityPromptContext[],
    categories?: { id: string; label?: string }[],
    templateOutline?: string,
    options?: { isGuest?: boolean },
  ): Promise<{
    name: string;
    type: string;
    summary: string;
    description: string;
    labels?: string[];
    plotHook?: string;
    relationshipBack?: string;
  }>;
}

export interface ConnectedEntityPromptContext {
  title: string;
  type: string;
  relation: string;
  content: string;
}

export interface ImageGenerationOptions {
  provider?: "gemini" | "cloudflare" | "custom";
  baseUrl?: string;
  cloudflareAccountId?: string;
  /**
   * Negative direction for providers exposing a dedicated field. Providers
   * without one receive negatives inline in the prompt instead; see
   * `formatForProvider` in the schema package.
   */
  negativePrompt?: string;
  /**
   * Output size for providers that take explicit dimensions. Derived from the
   * composed aspect ratio so the request matches the framing the prompt asks
   * for; providers that infer size from the prompt ignore it.
   */
  dimensions?: { width: number; height: number };
}

export interface DistilledVisualSubject {
  /** The subject layer: physical facts only. */
  subject: string;
  /**
   * Standing the vault canon implies — "worshipped", "prayed to", "a legend
   * told to children". Only the canon says this; labels and the subject text
   * usually do not. Absent when unstated, unreadable, or AI is unavailable.
   */
  stature?: string;
}

export interface ImagePromptAuthorUsage {
  promptTokens?: number | null;
  candidatesTokens?: number | null;
  totalTokens?: number | null;
}

export interface ImagePromptAuthorRequest {
  apiKey: string;
  modelName: string;
  brief: ArtDirectionBrief;
  entityContext?: ImageEntityContext;
  subjectSeed?: string;
  retrievedContext?: string;
  demoMode?: boolean;
  abortSignal?: AbortSignal;
  maxPromptLength?: number;
}

export interface ImagePromptAuthorResult {
  enrichmentMode: ImagePromptEnrichmentMode;
  fallbackReason?: ImagePromptFallbackReason;
  prompt: string;
  negativeTerms: string[];
  visualAnchors: string[];
  statureId?: StatureId;
  statureSource?: StatureSource;
  resolvedStyle?: string;
  themeResolutionSource: ThemeResolutionSource;
  repaired: boolean;
  attempts: number;
  validationIssues: string[];
  latencyMs: number;
  usage?: ImagePromptAuthorUsage | null;
}

export interface ImageGenerationService {
  generateImage(
    apiKey: string,
    prompt: string,
    modelName: string,
    options?: ImageGenerationOptions,
  ): Promise<Blob>;
  /**
   * Resolves vault canon into a descriptive subject phrase, plus the stature
   * that canon implies. Art Direction v2 composes category, theme, camera, and
   * negatives around the result, so this returns the subject layer only —
   * never a complete image prompt.
   */
  distillVisualSubject(
    apiKey: string,
    query: string,
    context: string,
    modelName: string,
    demoMode?: boolean,
  ): Promise<DistilledVisualSubject>;
  authorImagePrompt?(
    request: ImagePromptAuthorRequest,
  ): Promise<ImagePromptAuthorResult>;
}

// ─── Sound Bite ───────────────────────────────────────────────────────────────

export type SoundBiteVoiceMode = "entity" | "scholar";

export interface VaultEntitySummary {
  title: string;
  type: string;
  summary: string;
}

/**
 * Voice characteristics used for TTS synthesis.
 * Shared between oracle-engine (generation) and the persisted SoundBite entity field.
 */
export interface VoiceProfile {
  gender: "male" | "female" | "neutral";
  ageRange: "child" | "young-adult" | "middle-aged" | "elder";
  /** e.g. "Hungarian", "Queen's English", null/undefined if unspecified */
  accent?: string | null;
  /** e.g. "gruff", "serene", "commanding", "scholarly" */
  tone: string;
}

export interface SoundBiteRequest {
  entity: Entity;
  voiceMode: SoundBiteVoiceMode;
  /** Condensed list of other vault entities for scholar lookup */
  vaultEntitySummaries: VaultEntitySummary[];
  /**
   * When provided, reuse this voice profile for TTS instead of the one the
   * LLM infers — preserves speaker timbre across same-mode regenerations.
   * Only applied when the saved bite's voiceMode matches the current mode.
   */
  voiceProfile?: VoiceProfile;
}

export interface ScholarAttribution {
  name: string;
  title: string;
}

export interface SoundBiteResult {
  transcript: string;
  audioBlob: Blob | null; // null if TTS unavailable/failed
  voiceMode: SoundBiteVoiceMode;
  scholarAttribution?: ScholarAttribution;
  /** The voice profile used for TTS — save this to preserve voice consistency on regeneration */
  voiceProfile: VoiceProfile;
}

export interface SoundBiteGenerationService {
  generateSoundBite(
    apiKey: string,
    modelName: string,
    request: SoundBiteRequest,
    options?: { isGuest?: boolean; isDemoMode?: boolean },
  ): Promise<SoundBiteResult>;
}
