/**
 * Shared contracts for the campaign generator engine.
 *
 * This package is framework-free and MUST NOT import web-app stores. The web
 * app builds the bounded {@link GeneratorVaultContext} and injects vault
 * persistence dependencies into {@link CampaignGeneratorService}.
 */
import type { LanguageProfileV1, StatSheet } from "schema";
import type { GeneratorMechanicsBundle } from "./tov-mechanics-schema";
import type { OverusedNamePatterns } from "./naming-policy";
import type { StarSystemBody } from "./public-star-system";
import type {
  ConstellationPattern,
  ConstellationInterpretation,
  NightSkyData,
} from "./public-constellation";
import type { PointCrawlNetwork } from "./point-crawl-state";
import type { MysteryGraph } from "./mystery-graph";
import type { BusinessDocument } from "./business-state";
import type { MagicSystemDocument } from "./public-magic-system-types";
import type { OneShotAdventure } from "./one-shot-types";
import type { StagedProgressStep } from "./staged-progress";
import type { VisualCueGroups } from "./visual-cues-field";

export type GeneratorId =
  | "npc"
  | "faction"
  | "faction-roster"
  | "settlement"
  | "magic-item"
  | "magic-system"
  | "minor-magic-item"
  | "artifact"
  | "event"
  | "ship"
  | "language"
  | "news-sheet"
  | "dungeon"
  | "adventure"
  | "quest"
  | "rumour"
  | "puzzle"
  | "plot-twist"
  | "villain"
  | "world"
  | "council-vote"
  | "secret-society"
  | "star-system"
  | "constellation"
  | "alien-race"
  | "creature"
  | "random-table"
  | "encounter"
  | "heist"
  | "holiday"
  | "tome"
  | "point-crawl"
  | "business"
  | "mystery-investigation"
  | "one-shot";

export const SUPPORTED_GENERATOR_IDS: readonly GeneratorId[] = [
  "npc",
  "faction",
  "faction-roster",
  "settlement",
  "magic-item",
  "magic-system",
  "minor-magic-item",
  "artifact",
  "event",
  "ship",
  "language",
  "news-sheet",
  "dungeon",
  "adventure",
  "quest",
  "rumour",
  "puzzle",
  "plot-twist",
  "villain",
  "world",
  "council-vote",
  "secret-society",
  "star-system",
  "constellation",
  "alien-race",
  "creature",
  "random-table",
  "encounter",
  "heist",
  "holiday",
  "tome",
  "point-crawl",
  "business",
  "mystery-investigation",
  "one-shot",
] as const;

/** A user-configurable field for a generator. */
export interface GeneratorOptionDefinition {
  id: string;
  label: string;
  description?: string;
  control: "radio" | "select" | "checkbox" | "text" | "textarea" | "number";
  choices?: Array<{ value: string; label: string }>;
  min?: number;
  max?: number;
  step?: number;
  required?: boolean;
  defaultValue?: unknown;
  visibleWhen?: {
    optionId: string;
    values?: string[];
    notValues?: string[];
  };
}

/**
 * A relationship the model proposes between the generated entity and an existing
 * vault entity, referenced by its exact title. The web app resolves the title to
 * an id and may auto-create the edge on save.
 */
export interface SuggestedConnection {
  /** Exact title of an existing entity from the provided world context. */
  targetTitle: string;
  /** Short relationship label, e.g. "ally", "rival", "located in". */
  relationship: string;
}

/** Raw structured output produced by a generator before draft mapping. */
export interface GeneratorOutput {
  title: string;
  summary: string;
  lore: string;
  labels: string[];
  /**
   * Rich, fully-rendered body for public/SEO surfaces. Distinct from {@link
   * summary} (one sentence) and {@link lore} (vault markdown). When absent,
   * consumers should fall back to `lore`.
   */
  content?: string;
  /** Proposed relationships to existing entities (by exact title). */
  connections?: SuggestedConnection[];
  /** Generated details that do not map onto a known template heading. */
  unmappedDetails?: string;
  /** Canonical rules for language generators; markdown fields are derived. */
  languageProfile?: LanguageProfileV1;
  languageProfileVersion?: 1;
  /**
   * Structured major-body data for the star-system generator, driving its
   * orbital diagram. Absent for every other generator.
   */
  bodies?: StarSystemBody[];
  /** Star-system generator's primary star spectral class, e.g. "G", "Neutron Star". */
  starType?: string;
  observances?: Array<{
    name: string;
    type: string;
    when: string;
    observers: string;
    traditions: string;
    tension: string;
  }>;
  /**
   * Structured star-pattern data for the constellation generator, driving a
   * future star-chart diagram. Absent for every other generator.
   */
  pattern?: ConstellationPattern;
  /** Constellation generator's cultural interpretation(s) of `pattern`. */
  interpretations?: ConstellationInterpretation[];
  /** Night-sky mode's full set of constellations for one culture. */
  nightSky?: NightSkyData;
  /** Structured point-crawl network graph and keyed locations. */
  pointCrawl?: PointCrawlNetwork;
  /** The clue network of a staged mystery, for the GM-only graph. */
  mysteryGraph?: MysteryGraph;
  /** Structured business document (14 sections plus optional management). */
  business?: BusinessDocument;
  /** Structured magic system tradition plus linked institution and resource. */
  magicSystem?: MagicSystemDocument;
  /** Structured one-shot adventure for review, editing and safe saving. */
  oneShot?: OneShotAdventure;
  /** Staged one-shot run metadata (fallback, review skipped, cover cues). */
  oneShotMeta?: OneShotRunMeta;
  /** Structured system mechanics (e.g. Tales of the Valiant BFRD stats). */
  mechanics?: GeneratorMechanicsBundle;
  /** Associated game system id (e.g. "tales-of-the-valiant"). */
  systemId?: string;
}

/** Staged one-shot run diagnostics and artwork cue metadata. */
export interface OneShotRunMeta {
  aiFallback?: boolean;
  aiReviewSkipped?: boolean;
  aiPartialFallback?: string[];
  coverLocation?: string;
  visualCues?: string[];
  visualCueGroups?: VisualCueGroups;
}

/** An excerpt of an existing entity included in {@link GeneratorVaultContext}. */
export interface VaultContextEntityExcerpt {
  id: string;
  title: string;
  type: string;
  relationship?: string;
  contentExcerpt: string;
  loreExcerpt?: string;
  labels?: string[];
  visibility?: "visible" | "hidden";
}

/** Reference to a vault entity that grounded generation, preserving visibility. */
export interface ContextProvenanceEntry {
  id: string;
  title: string;
  visibility?: "visible" | "hidden";
}

/** One explicitly selected saved language, structured or legacy-readable. */
export interface SelectedLanguageContext extends VaultContextEntityExcerpt {
  languageProfile?: LanguageProfileV1;
  languageProfileVersion?: 1;
  legacy: boolean;
}

export type IncludedContextCategory =
  | "theme"
  | "categories"
  | "source"
  | "neighbors"
  | "world"
  | "titles"
  | "labels"
  | "languages";

export type TemplateSource = "none" | "system" | "vault-custom";

/** Bounded campaign context built by the web app and passed into generation. */
export interface GeneratorVaultContext {
  themeId?: string;
  themeName?: string;
  /** The theme's own genre/tone description (e.g. "Space opera, galactic conflict…"). */
  themeDescription?: string;
  /** Current in-world campaign date/year, when the vault's calendar sets one. */
  currentDate?: string;
  targetEntityType?: string;
  categoryLabels: Array<{ id: string; label: string }>;
  templateOutline?: string;
  templateSource?: TemplateSource;
  applyTemplate: boolean;
  sourceEntity?: VaultContextEntityExcerpt;
  neighbors: VaultContextEntityExcerpt[];
  /**
   * A bounded sample of existing vault entities (excerpts) used as positive
   * world grounding — distinct from {@link neighbors} (graph-connected) and
   * {@link existingTitles} (name ban list).
   */
  worldSample: VaultContextEntityExcerpt[];
  existingTitles: string[];
  /**
   * Subset of {@link existingTitles} whose vault entities are GM-only/hidden
   * (not player-visible), so prompt builders can tag them `(GM-only)` and
   * emit secrecy directives even when they fall outside the bounded sample.
   */
  hiddenTitles?: string[];
  /**
   * Words, openings and endings the vault's names already lean on, computed
   * over ALL same-type titles (the {@link existingTitles} ban list is capped,
   * so it would see only a slice of a large vault).
   */
  overusedNamePatterns?: OverusedNamePatterns;
  /** A random sample of the vault's own same-type names, to anchor the naming style by example. */
  nameExamples?: string[];
  nameExamplesVisibility?: "visible" | "hidden";
  /**
   * Naming conventions the vault itself records for the culture this entity
   * belongs to (e.g. a note saying "Stormber names draw on Magyar"). When set,
   * {@link nameExamples} are that culture's names too.
   */
  cultureNaming?: { culture: string; guidance: string[] };
  cultureNamingVisibility?: "visible" | "hidden";
  bannedNames?: string[];
  labelSuggestions: string[];
  includedContext: IncludedContextCategory[];
  /** Authoritative only after an explicit user selection. */
  selectedLanguage?: SelectedLanguageContext;
}

export type LaunchMode = "workspace" | "contextual";

/** A request to generate a draft. */
export interface GeneratorRunRequest {
  generatorId: GeneratorId;
  options: Record<string, unknown>;
  useAI: boolean;
  /** Free-form instructions from the user, applied with highest priority. */
  instructions?: string;
  /**
   * Required. Defaults to "workspace" (the neutral world theme) when the
   * campaign has no active world theme.
   */
  themeId: string;
  launchMode?: LaunchMode;
  sourceEntityId?: string;
  relationshipLabel?: string;
  /** Explicit primary language choice; absent means no authoritative profile. */
  primaryLanguageId?: string;
  vaultContext?: GeneratorVaultContext;
  interaction?: GeneratorInteractionRequest;
  /**
   * A name chosen by the fast name-only pre-pass (see `name-candidates.ts`).
   * Set by the service just before the main prompt is built; never by callers.
   */
  nameSuggestion?: string;
  /**
   * Story ideas for an adventure. Set by the service just before the prompt is
   * built; never by callers.
   */
  adventureAngles?: Record<string, readonly string[]>;
}

/** A transient, reviewable result produced before save. */
export interface GeneratedDraft {
  /** Stable identity for one generated six-rumour batch, retained on restore. */
  rumourBatchId?: string;
  title: string;
  entityType: string;
  summary: string;
  lore: string;
  labels: string[];
  /** Rich public/SEO body carried through from {@link GeneratorOutput.content}. */
  content?: string;
  sourceGeneratorId: GeneratorId;
  sourceEntityId?: string;
  relationshipLabel?: string;
  /** Proposed relationships to existing entities (by exact title). */
  connections?: SuggestedConnection[];
  templateOutline?: string;
  templateApplied: boolean;
  unmappedDetails?: string;
  /** Canonical language rules carried unchanged through review and save. */
  languageProfile?: LanguageProfileV1;
  languageProfileVersion?: 1;
  primaryLanguageId?: string;
  primaryLanguageTitle?: string;
  primaryLanguageVisibility?: "visible" | "hidden";
  /** Carried through from {@link GeneratorOutput.bodies} for the star-system generator's orbital diagram. */
  bodies?: StarSystemBody[];
  /** Carried through from {@link GeneratorOutput.starType}. */
  starType?: string;
  /** Carried through from {@link GeneratorOutput.pattern}. */
  pattern?: ConstellationPattern;
  /** Carried through from {@link GeneratorOutput.interpretations}. */
  interpretations?: ConstellationInterpretation[];
  /** Carried through from {@link GeneratorOutput.nightSky}. */
  nightSky?: NightSkyData;
  observances?: Array<{
    name: string;
    type: string;
    when: string;
    observers: string;
    traditions: string;
    tension: string;
  }>;
  /**
   * Source and direct neighbor entity references supplied from the vault context
   * that grounded this generation.
   */
  contextProvenance?: ContextProvenanceEntry[];
  /** Carried through from {@link GeneratorOutput.pointCrawl}. */
  pointCrawl?: PointCrawlNetwork;
  /** Carried through from {@link GeneratorOutput.mysteryGraph}. */
  mysteryGraph?: MysteryGraph;
  /** Carried through from {@link GeneratorOutput.business}. */
  business?: BusinessDocument;
  /** Carried through from {@link GeneratorOutput.magicSystem}. */
  magicSystem?: MagicSystemDocument;
  /** Carried through from {@link GeneratorOutput.oneShot}. */
  oneShot?: OneShotAdventure;
  /** Carried through from {@link GeneratorOutput.oneShotMeta}. */
  oneShotMeta?: OneShotRunMeta;
  /** Structured system mechanics (e.g. Tales of the Valiant BFRD stats). */
  mechanics?: GeneratorMechanicsBundle;
  /** Associated game system id (e.g. "tales-of-the-valiant"). */
  systemId?: string;
  /** Bound stat sheet to attach upon vault save. */
  statSheet?: StatSheet;
}

/** The user's explicit decision to save a reviewed draft. */
export interface DraftSaveRequest {
  draft: GeneratedDraft;
  createRelationship: boolean;
  relationshipLabel?: string;
  start_date?: { year: number; month: number; day: number };
}

export interface DraftSaveResult {
  entityId: string;
  relationshipCreated: boolean;
}

/** One supported generator exposed inside the campaign app. */
export interface CampaignGeneratorDefinition {
  id: GeneratorId;
  label: string;
  description: string;
  /** Vault category id (NOT the generator id). See README/data-model mapping. */
  entityType: string;
  /**
   * Fallback generation brief used when the user provides no instructions, so
   * the model always has direction for this category.
   */
  defaultInstruction: string;
  icon: string;
  options: GeneratorOptionDefinition[];
  defaults: Record<string, unknown>;
  generate: (request: GeneratorRunRequest) => GeneratorOutput;
  mapOutputToDraft: (
    output: GeneratorOutput,
    request: GeneratorRunRequest,
  ) => GeneratedDraft;
  /** Build an AI prompt string from the run request (including vault context). */
  buildPrompt: (request: GeneratorRunRequest) => string;
}

/**
 * Provider-neutral streaming event contract (#2423), mirrored by hand from
 * oracle-proxy's `GenerationEvent` (apps/workers/oracle-proxy/src/llm/types.ts)
 * and ai-engine's copy (packages/ai-engine/src/client-manager.ts) — no shared
 * package crosses the Worker/client/generator-engine boundary, so this stays
 * a structural match kept in sync by hand, same as every other type on this
 * wire contract (`AIGeneratorCompleteOptions` mirrors oracle-proxy's request
 * shape the same way). `field` is generator-engine's own addition on top of
 * the wire contract: a caller-side incremental-JSON-scanner result, not
 * something the Worker or ai-engine ever produce themselves.
 */
export type GenerationEvent =
  | { type: "started" }
  | { type: "delta"; text: string }
  | { type: "field"; key: string; value: unknown }
  | {
      type: "complete";
      text: string;
      interactionId?: string;
      usage?: { promptTokens: number; completionTokens: number };
      /**
       * True when this result came from replaying the full prompt after the
       * server-side interaction id expired (see `AIGeneratorCompleteResult`).
       * Another generator-engine-only addition on top of the wire contract,
       * same rationale as `field` above — the interaction-degrade branch of
       * `completeStream` needs to report this so callers (e.g.
       * `generateDraftStream`) don't have to assume `false`.
       */
      replayed?: boolean;
    }
  | { type: "error"; error: string }
  /** A new pass is starting in a multi-pass generator workflow. */
  | { type: "phase"; label: string; steps?: StagedProgressStep[] };

/**
 * AI generation boundary injected by the web app. The package sends a prompt
 * string and receives a raw JSON string; all AI client details stay in the app.
 */
export interface AIGeneratorGateway {
  complete(
    prompt: string,
    systemInstruction: string,
    options?: AIGeneratorCompleteOptions,
  ): Promise<string | AIGeneratorCompleteResult>;
  /**
   * Opens a real multi-turn chat session (#2033/#2034/#2035): each `send()`
   * on the returned session is a turn on the same underlying conversation, so
   * a later pass sees an earlier pass's actual output as history rather than
   * a hand-summarized re-injection of it. Distinct from `complete()`'s
   * `interaction`/`previousInteractionId` option, which is server-side state
   * scoped to continuity across separate `generateDraft()` calls (e.g. UI
   * re-rolls) — this is in-process state for chaining passes within a single
   * generation, and the two should not be mixed. Optional so existing
   * `complete()`-only gateway implementations and test doubles keep working;
   * generators requiring a chat session should treat its absence the same as
   * `aiGateway` being unset (AI path unavailable, fall back to local tables).
   */
  startChat?(systemInstruction: string): Promise<AIGeneratorChatSession>;
  /**
   * Streaming counterpart to `complete()` (#2423): re-emits provider text as
   * it arrives instead of resolving once at the end. Optional — same
   * fallback contract as `startChat?` above; a caller should treat its
   * absence as "streaming unavailable, use `complete()`" rather than an
   * error. Implementations degrade to a single `started`→`complete` pair
   * (no real `delta`s) for any request they can't actually stream (e.g. an
   * interaction-backed request in this v1) rather than omitting the method.
   */
  completeStream?(
    prompt: string,
    systemInstruction: string,
    options?: AIGeneratorCompleteOptions,
  ): AsyncGenerator<GenerationEvent>;
}

export interface AIGeneratorChatSession {
  /** Sends one turn and returns its text, awaiting the full response. */
  send(userMessage: string, signal?: AbortSignal): Promise<string>;
  /** Streams one chat turn when the backing provider supports it. */
  sendStream?(
    userMessage: string,
    signal?: AbortSignal,
  ): AsyncGenerator<GenerationEvent>;
}

export interface GeneratorInteractionRequest {
  input: string;
  previousInteractionId?: string | null;
  store?: boolean;
  /**
   * Full prompt replayed when the server-side interaction id has expired.
   * The gateway owns expiry detection because it wraps the concrete AI client.
   */
  replayPrompt?: string;
}

export interface AIGeneratorCompleteOptions {
  interaction?: GeneratorInteractionRequest;
  generationConfig?: {
    temperature?: number;
    topP?: number;
    maxOutputTokens?: number;
    responseMimeType?: string;
  };
  /**
   * Cancels an in-flight `completeStream()` call (#2423) — a user closing
   * the generator modal or clicking Cancel mid-generation. Only meaningful
   * for `completeStream`; `complete()` implementations may ignore it, since
   * a buffered call has no partial UI state worth tearing down early.
   */
  signal?: AbortSignal;
  /**
   * Skips the automatic vault-tool loop on gateways that wire one, keeping
   * multi-stage runs single-shot, bounded, and visibility-safe.
   */
  disableVaultTools?: boolean;
}

export interface AIGeneratorCompleteResult {
  text: string;
  interactionId?: string;
  usedInteraction: boolean;
  replayed?: boolean;
}

export interface GeneratorPromptMetrics {
  generatorId: GeneratorId;
  usedInteraction: boolean;
  replayed: boolean;
  fullPromptChars: number;
  sentPromptChars: number;
  savedPromptChars: number;
  estimatedFullPromptTokens: number;
  estimatedSentPromptTokens: number;
  estimatedSavedTokens: number;
}

/**
 * Declares whether AI generation is permitted and available in the current
 * session. Injected by the web app; the package MUST NOT read AI stores directly.
 */
export interface AIPolicy {
  /** Whether the user has AI enabled in their settings. */
  isEnabled: boolean;
  /** Whether the AI service is reachable (network / key available). */
  isAvailable: boolean;
}

/** Thrown when an unknown generator id is requested. Safe to show to users. */
export class UnsupportedGeneratorError extends Error {
  constructor(public readonly generatorId: string) {
    super(`That generator ("${generatorId}") is not available.`);
    this.name = "UnsupportedGeneratorError";
  }
}

/**
 * Context provided to the random table generator.
 */
export interface RandomTableGenerationContext {
  /** The theme or topic of the table (e.g. "Docklands Encounters", "Smuggler Rumors") */
  topic: string;
  /** Number of entries to generate (2-50, defaults to standard dice sizes like 6, 8, 10, 12, 20) */
  count?: number;
  /** Freeform user instructions or campaign notes taking highest priority */
  campaignContext?: string;
  /** Names of existing tables and decks available for sub-table reference emission */
  availableTables?: string[];
  /** Relevant entities retrieved from the active vault for lore grounding */
  worldEntities?: Array<{
    title: string;
    category?: string;
    summary?: string;
  }>;
  /** The active visual/genre theme for stylistic tone matching */
  theme?: string;
}

/**
 * A generated candidate entry awaiting user review.
 */
export interface CandidateTableEntry {
  /** Unique transient client ID for UI selection & editing tracking */
  id: string;
  /** Generated entry text (may contain {table_name} nested references) */
  text: string;
  /** Inferred default weight (usually 1) */
  weight: number;
  /** Discovered entity names referenced in the text */
  matchedEntities?: string[];
  /** Discovered sub-table names referenced in the text */
  matchedSubTables?: string[];
  /** Selection status in the review preview (defaults to true) */
  selected: boolean;
}

/**
 * Structured output schema from the AI model.
 */
export interface GeneratedTableOutput {
  /** Suggested table title based on the topic */
  title: string;
  /** Suggested short description */
  description?: string;
  /** List of generated row texts */
  entries: Array<{
    text: string;
    weight?: number;
  }>;
}
