import type { LoreDeltaTracker } from "@codex/oracle-engine";
import type {
  buildAdventurePrompt,
  ContextDiagnostics,
  ContextUsage,
  RetrievalDiagnostics,
  AdventureSession,
  AdventureToolCallDiagnostic,
  AdventureTurnProposal,
  AdventureWorldStyle,
  DirectorDeliveryTrace,
  GenerationResetReason,
  GenerationThreadMode,
  PromptAdventurePackage,
  ResolvedSourceExcerpt,
  SuppliedRollOutcome,
} from "@codex/adventure-engine";
import type { VaultToolCall, VaultToolExecutionResult } from "./vault-tools";

export type AdventureVaultToolExecutor = (
  call: VaultToolCall,
  signal?: AbortSignal,
) => Promise<VaultToolExecutionResult>;

export interface NarrationPreviewMeta {
  revealSecretIds?: readonly string[];
}

export interface AdventureTurnGenerationRequest {
  session: AdventureSession;
  /** Local diagnostic metadata only, never part of the model prompt. */
  retrievalDiagnostics?: RetrievalDiagnostics;
  phase: "opening" | "action" | "roll-resolution";
  playerAction?: string;
  rollResolution?: SuppliedRollOutcome;
  anchors: ResolvedSourceExcerpt[];
  relevant: ResolvedSourceExcerpt[];
  /** Vault genre or theme; plain data so it crosses the worker boundary. */
  worldStyle?: AdventureWorldStyle;
  /** Why the previous reply could not be used; set only on the one automatic retry. */
  correction?: string;
  /** Scene-context excerpts of the pinned adventure package; plain data. */
  adventurePackage?: PromptAdventurePackage;
  /** ESSER vaults only: compact rules and sheet state for the GM (#5841). */
  esserContext?: string;
  /** QA-only Director treatment; omitted in production requests. */
  directorEnabled?: boolean;
  /** QA-only transport condition. `stateless` bypasses retained interactions. */
  contextMode?: "retained" | "reconstructed";
  signal?: AbortSignal;
  /** Ephemeral player-facing preview; never a committed or trusted turn. */
  onNarration?: (text: string, meta?: NarrationPreviewMeta) => void;
  /** Optional read-only local vault tool executor (runs on main thread). */
  executeVaultTool?: AdventureVaultToolExecutor;
  /** Ephemeral UI status callback while local vault tools are executing. */
  onToolStatus?: (searching: boolean) => void;
}

export interface AdventureAIClient {
  getModel(
    apiKey: string,
    modelName: string,
    systemInstruction?: string,
  ): Promise<{
    generateContent(
      input: unknown,
      requestOptions?: { signal?: AbortSignal },
    ): Promise<{ response: { text(): string } }>;
  }>;
  sendInteraction?: (params: {
    model: string;
    input: string;
    systemInstruction?: string;
    previousInteractionId?: string | null;
    storeConversation?: boolean;
    generationConfig?: Record<string, unknown>;
    reasoningEffort?: "low" | "medium" | "high" | "xhigh";
    signal?: AbortSignal;
  }) => Promise<{ id: string; text: string; usage?: ContextUsage }>;
  sendInteractionStream?: (params: {
    model: string;
    input: string;
    systemInstruction?: string;
    previousInteractionId?: string | null;
    generationConfig?: Record<string, unknown>;
    reasoningEffort?: "low" | "medium" | "high" | "xhigh";
    signal?: AbortSignal;
  }) => AsyncIterable<
    | { type: "started" }
    | { type: "delta"; text: string }
    | { type: "complete"; text: string; id: string }
    | { type: "error"; error: string }
  >;
}

export interface AdventureGenerationOptions {
  apiKey?: string;
  modelName?: string;
  reasoningEffort?: "low" | "medium" | "high" | "xhigh";
  signal?: AbortSignal;
}

/**
 * #5112: how a generation was produced, reported by the service so the app
 * layer can build the committed-turn generation descriptor. Values are
 * bounded diagnostics from the actual transport and prompt selection.
 */
export interface AdventureGenerationInfo {
  /** Model registry key, when the service can resolve one. Never a raw provider ID. */
  contextDiagnostics?: ContextDiagnostics;
  modelKey?: string;
  reasoningEffort?: "low" | "medium" | "high" | "xhigh";
  /** Provider-managed interaction vs. stateless generation. */
  transport?: "interaction" | "stateless";
  /** Bounded request/source diagnostics for committed-turn review. */
  requestChars?: number;
  sourceCounts?: Record<string, number>;
  scenarioIds?: string[];
  /** Actual provider-thread state observed by the generation service. */
  threadMode?: GenerationThreadMode;
  /** Bounded reason when the provider thread was actually reset. */
  resetReason?: GenerationResetReason;
  /** Bounded trace of Director guidance actually delivered on the outgoing request (#5195). */
  directorDelivery?: DirectorDeliveryTrace;
  /** Bounded GM-only local vault tool-call diagnostics (names/IDs/latency only, no raw lore). */
  toolCalls?: AdventureToolCallDiagnostic[];
}

export type AdventurePrompt = ReturnType<typeof buildAdventurePrompt>;

/**
 * A generation result: the validated turn proposal plus, when the service
 * could classify it, how it was produced. Extra field is additive; older
 * callers that ignore it keep working.
 */
export type AdventureTurnGenerationResult = AdventureTurnProposal & {
  generationInfo?: AdventureGenerationInfo;
};

export interface AdventureInteraction {
  /** Only acknowledged after the local OPFS session commits this proposal. */
  previousInteractionId: string | null;
  tracker: LoreDeltaTracker;
  successfulTurns: number;
  revision: number | null;
  stateSnapshot: Record<string, unknown> | null;
  sourceHashes: Map<string, string>;
  modelName: string | null;
  /** A validated model reply is not necessarily a committed adventure turn. */
  pending: {
    id: string;
    revision: number;
    modelName: string;
    state: Record<string, unknown>;
    sourceEntries: Array<{ id: string; snippet: string; hash: string }>;
  } | null;
}
