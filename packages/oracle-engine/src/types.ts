/**
 * Oracle Engine Type Definitions
 */

import type { EntityType, Category } from "schema";

/**
 * Connection mode for the Oracle service.
 * - `system-proxy`: Uses the Cloudflare Worker proxy (no user API key required)
 * - `custom-key`: Uses the user's own Gemini API key directly
 */
export type ConnectionMode = "system-proxy" | "custom-key";

export type EntityDiscoveryMode = "off" | "suggest" | "auto-create";
export type ConnectionDiscoveryMode = "off" | "suggest" | "auto-apply";

export interface OracleAutomationPolicy {
  entityDiscovery: EntityDiscoveryMode;
  connectionDiscovery: ConnectionDiscoveryMode;
}

/**
 * Oracle message role types
 */
export type MessageRole = "user" | "assistant" | "system";

/** A stored `@` mention. The entity id is the only thing used for resolution. */
export interface MessageMention {
  entityId: string;
  displayName: string;
  entityType: string;
  start: number;
  end: number;
}

/**
 * Oracle message structure
 */
export interface ChatMessage {
  id: string;
  role: MessageRole;
  content: string;
  cue?: string;
  type?: "text" | "image" | "wizard" | "roll";
  imageUrl?: string;
  imageBlob?: Blob;
  entityId?: string;
  /** Entities picked with `@` in the composer (#4052). Stored as data, never as text. */
  mentions?: MessageMention[];
  /** Entity ids the assistant reply was grounded in (#4052). Stored as data. */
  sources?: string[];
  archiveTargetId?: string;
  wizardType?: "connection" | "merge";
  timestamp?: number;
  rollResult?: any;
  hasDrawAction?: boolean;
  isDrawing?: boolean;
  proposals?: DiscoveryProposal[];
}

/**
 * Oracle intent types for command parsing
 */
export type OracleIntentType =
  | "query"
  | "create"
  | "update"
  | "delete"
  | "connect"
  | "connect-ai"
  | "merge"
  | "merge-ai"
  | "plot"
  | "chat"
  | "guest-chat"
  | "roll"
  | "revise"
  | "wizard"
  | "help"
  | "clear"
  | "draw"
  | "roll-table"
  | "draw-deck"
  | "error";

/**
 * Parsed Oracle command intent
 */
export interface OracleIntent {
  type: OracleIntentType;
  query?: string;
  cue?: string;
  /** Mentions resolved at send time (#4052). */
  mentions?: MessageMention[];
  /** Resolved, visible entity ids to pin into retrieval (#4052). */
  pinnedEntityIds?: string[];
  data?: any;
  entityId?: string;
  entityName?: string;
  entityType?: string;
  isDrawing?: boolean;
  isAIIntent?: boolean;
  wizardType?: "connection" | "merge";
  rollExpression?: string;
  formula?: string;
  sourceName?: string;
  targetName?: string;
  /** Number of cards to draw for a `draw-deck` intent. Defaults to 1. */
  drawCount?: number;
  /**
   * `sourceName` with a trailing number stripped, when one was present. The
   * executor prefers whichever of the two actually names a deck, so a deck
   * genuinely called "Deck 52" still resolves.
   */
  countedName?: string;
  label?: string;
  message?: string;
  instructions?: string;
}

/**
 * AI revision draft state
 */
export interface RevisionDraft {
  entityId: string;
  /** Optional ID of the ChatMessage that triggered this draft proposal */
  messageId?: string;
  source?: "revise" | "oracle-chat" | "merge";
  chronicle: string;
  lore: string;
  merge?: {
    sourceIds: string[];
    finalContent: unknown;
  };
  timestamp: number;
  /** When true, discarding this draft deletes the entity (e.g. generator skeleton). */
  deleteOnDiscard?: boolean;
  /** True when accepting this draft should add it to the active generator session. */
  generatorSessionCommit?: boolean;
}

/**
 * Undoable action for history management
 */
export interface UndoableAction {
  id: string;
  type?: string;
  timestamp: number;
  description: string;
  messageId?: string;
  undo: () => Promise<void>;
  redo: () => Promise<void>;
}

/**
 * Transient draft state used during chat
 */
export interface PendingDraft {
  id: string;
  title: string;
  type: EntityType;
  description: string;
  sourceMessageIds: string[];
  state: "new" | "update";
}

/**
 * Proposal for UI rendering (Discovery Chips)
 */
export interface DiscoveryProposal {
  entityId?: string; // Present if 'update'
  title: string;
  type: EntityType;
  draft: {
    lore: string;
    chronicle: string;
  };
  confidence: number;
}

/**
 * Per-candidate retrieval metadata captured for in-memory Oracle diagnostics.
 * Stores metadata only (never full entity lore bodies).
 */
export interface OracleRetrievedCandidateDiagnostic {
  id: string;
  matchType?: string;
  score?: number;
  status: "delivered" | "truncated" | "omitted";
  reason?: string;
}

/**
 * Adventure Play context inclusion metadata for one Oracle turn.
 */
export interface OracleAdventureContextDiagnostic {
  included: boolean;
  mode?: "auto" | "custom" | "off";
  sessionIds: string[];
  charCount: number;
  blockedReason?: string;
}

/**
 * Provider token usage reported for one Oracle turn (when available).
 */
export interface OracleGenerationUsageDiagnostic {
  promptTokens?: number | null;
  candidatesTokens?: number | null;
  totalTokens?: number | null;
}

/**
 * Generation and transport metadata for one Oracle turn.
 */
export interface OracleGenerationDiagnostic {
  model: string;
  transport: "interaction" | "stateless";
  conversationId?: string;
  inputChars: number;
  latencyMs: number;
  usage?: OracleGenerationUsageDiagnostic | null;
  error?: string;
}

/**
 * Metadata for a single local vault tool call executed during an Oracle turn.
 * Contains only tool names, entity IDs, status, and latency — never raw lore.
 */
export interface OracleToolCallDiagnostic {
  name: string;
  ok: boolean;
  durationMs: number;
  entityIds?: string[];
}

/**
 * Session-scoped, in-memory diagnostic record for a single regular Oracle chat turn.
 * Never persisted to IndexedDB/OPFS and never sent to the LLM.
 */
export interface OracleTurnDiagnostic {
  timestamp: string;
  vaultId?: string;
  rawQuery: string;
  effectiveSearchQuery: string;
  focusTitle?: string;
  queryExpanded: boolean;
  primaryEntityId?: string;
  noRelevantMatch?: boolean;
  candidates: OracleRetrievedCandidateDiagnostic[];
  adventureContext: OracleAdventureContextDiagnostic;
  generation: OracleGenerationDiagnostic;
  toolCalls?: OracleToolCallDiagnostic[];
}

/**
 * Oracle execution context
 * Provides all services needed for Oracle operations
 */
export interface AdventurePlayContextResult {
  text?: string;
  /** Stable identity of the selected/resolved Adventure context for session keying. */
  contextKey?: string;
  /** Selected Adventure Play context mode for diagnostic reporting. */
  mode?: "auto" | "custom" | "off";
  /** Adventure session IDs included in the projected context. */
  sessionIds?: string[];
  /** Reason Adventure Play context was omitted or blocked (when `text` is absent). */
  blockedReason?: string;
}

export interface OracleExecutionContext {
  userId?: string;
  vaultId?: string;
  /** Whether the Gemini Interactions API delta flow is enabled (main-thread). */
  interactionsEnabled?: boolean;
  aiDisabled?: boolean;
  tier?: "lite" | "advanced";
  effectiveApiKey?: string | null;
  modelName: string;
  imageProvider?: "gemini" | "cloudflare" | "custom";
  customImageBaseUrl?: string;
  customImageApiKey?: string;
  customImageModel?: string;
  cloudflareAccountId?: string;
  cloudflareApiToken?: string;
  cloudflareModel?: string;
  isDemoMode?: boolean;
  isGuestMode?: boolean;
  getAdventurePlayContext?: () => Promise<
    string | AdventurePlayContextResult | undefined
  >;
  vault: any;
  uiStore: any;
  chatHistory: any;
  generator?: any;
  textGeneration?: any;
  imageGeneration?: any;
  contextRetrieval?: any;
  searchService?: any;
  nodeMergeService?: any;
  diceParser?: any;
  diceEngine?: any;
  diceHistory?: any;
  /** Random table and deck access for the /table and /deck commands (#2247). */
  randomSources?: any;
  graph?: any;
  undoRedo?: any;
  draftingEngine?: any;
  eventBus?: any;
  categories?: Category[];
  automationPolicy?: OracleAutomationPolicy;
  commandStack?: string[];
  proposeConnectionsForEntity?: (
    entityId: string,
    options?: { apply?: boolean; analysisText?: string },
  ) => Promise<number | void>;
  logActivity?: (event: {
    type: "discovery" | "archive" | "update";
    title: string;
    entityType: string;
    entityId?: string;
  }) => void | Promise<void>;
  /**
   * Optional non-blocking callback for recording session-scoped, in-memory
   * diagnostics for regular Oracle chat turns. Never called in Guest mode.
   */
  onTurnDiagnostic?: (diagnostic: OracleTurnDiagnostic) => void;
  /** Optional callback toggled while local vault tool calls are executing. */
  onToolStatus?: (searching: boolean) => void;
  /** Optional abort signal to cancel an in-flight tool-calling turn. */
  abortSignal?: AbortSignal;
}

/**
 * Oracle Background Worker Event Types
 */
export type OracleWorkerEventType =
  | "ORACLE_THINKING_START"
  | "ORACLE_THINKING_END"
  | "ORACLE_ENTITY_DISCOVERED"
  | "ORACLE_ERROR";

export interface OracleWorkerEvent {
  type: OracleWorkerEventType;
  payload?: any;
  vaultId?: string;
  requestId?: string;
}

/**
 * Interface for specialized command executors
 */
export interface OracleCommandExecutor {
  execute(
    intent: OracleIntent,
    context: OracleExecutionContext,
    onPartialResponse?: (partial: string) => void,
  ): Promise<void>;
}
