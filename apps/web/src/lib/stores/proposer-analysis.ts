import { isPrivateConnection } from "schema";
import type {
  Entity,
  TextGenerationToolTurnRequest,
  VaultMinimal,
} from "schema";
import { runOracleToolLoop } from "@codex/oracle-engine";
import {
  CONNECTION_PROPOSER_SYSTEM_INSTRUCTION,
  buildConnectionProposerPrompt,
  parseAndResolveProposals,
  type ConnectionTargetCandidate,
  type ExistingConnectionSummary,
  type Proposal,
} from "@codex/proposer";
import type { AISearchService } from "@codex/ai-engine/config";
import { getConsolidatedContext } from "@codex/ai-engine/text-generation-context";
import {
  VAULT_TOOL_DECLARATIONS,
  executeVaultToolCall,
  isRetrievalEntityVisible,
} from "@codex/ai-engine/vault-tools";

export const PROPOSER_MAX_TOOL_ROUNDS = 2;
const PROPOSER_TOOL_CHAR_BUDGET = 12_000;

export interface AnalyzeConnectionsWithToolsOptions {
  apiKey: string;
  modelName: string;
  vaultId: string;
  entityId: string;
  entity: Entity;
  vault: VaultMinimal;
  history: Proposal[];
  analysisText?: string;
  searchService?: AISearchService;
  getEntity?: (id: string) => Entity | undefined;
  loadEntityContent?: (
    id: string,
    signal?: AbortSignal,
  ) => Promise<{ content?: string; lore?: string } | undefined>;
  generateToolTurn: (request: TextGenerationToolTurnRequest) => Promise<{
    text?: string;
    functionCalls?: Array<{ name: string; args?: Record<string, unknown> }>;
  }>;
  signal?: AbortSignal;
  maxRounds?: number;
  maxToolResponseChars?: number;
  now?: () => number;
}

function createAbortError(message = "Connection analysis aborted"): Error {
  const err = new Error(message);
  err.name = "AbortError";
  return err;
}

export function collectExcludedTargetIds(
  entity: Entity | undefined,
  inboundConnections: Record<string, any> | undefined,
  entityId: string,
  history: Proposal[],
): Set<string> {
  const excludeIds = new Set<string>([entityId]);
  for (const conn of entity?.connections ?? []) {
    if (conn.target) excludeIds.add(conn.target);
  }
  for (const inbound of inboundConnections?.[entityId] ?? []) {
    if (inbound?.sourceId) excludeIds.add(inbound.sourceId);
  }
  for (const rejected of history) {
    if (rejected?.targetId) excludeIds.add(rejected.targetId);
  }
  return excludeIds;
}

function appendVisibleNeighbor(
  summaries: ExistingConnectionSummary[],
  seen: Set<string>,
  neighborId: string | undefined,
  label: string | undefined,
  hidden: boolean | undefined,
  vault: VaultMinimal,
): void {
  if ((vault.isGuest && hidden) || !neighborId || seen.has(neighborId)) {
    return;
  }
  const neighbor = vault.entities?.[neighborId];
  if (!isRetrievalEntityVisible(neighbor, vault)) return;
  seen.add(neighborId);
  summaries.push({
    id: neighbor.id,
    title: neighbor.title,
    ...(label ? { label } : {}),
  });
}

function collectVisibleExistingConnections(
  entity: Entity,
  vault: VaultMinimal,
): ExistingConnectionSummary[] {
  const summaries: ExistingConnectionSummary[] = [];
  const seen = new Set<string>();

  for (const conn of entity.connections ?? []) {
    appendVisibleNeighbor(
      summaries,
      seen,
      conn.target,
      conn.label,
      isPrivateConnection(conn),
      vault,
    );
  }

  for (const inbound of vault.inboundConnections?.[entity.id] ?? []) {
    appendVisibleNeighbor(
      summaries,
      seen,
      inbound?.sourceId,
      inbound?.connection?.label,
      isPrivateConnection(inbound?.connection),
      vault,
    );
  }

  return summaries;
}

function findSnapshotEntity(
  vaultSnapshot: VaultMinimal,
  id: string,
): Entity | undefined {
  return (
    vaultSnapshot.entities?.[id] ??
    vaultSnapshot.allEntities?.find((entity) => entity.id === id)
  );
}

/**
 * Pins vault tool lookups (`getEntity`, `loadEntityContent`, `searchService`) to
 * the originating vault snapshot so an in-flight analysis never reads from a
 * newly switched vault before cancellation finishes.
 */
export function createProposerVaultToolDeps(params: {
  vaultSource: {
    activeVaultId?: string | null;
    entities?: Record<string, Entity>;
    loadEntityContent?: (id: string) => Promise<void>;
  };
  vaultId: string;
  vaultSnapshot: VaultMinimal;
  entitiesRef: Record<string, Entity> | undefined;
  searchService: AISearchService;
}): {
  searchService: AISearchService;
  getEntity: (id: string) => Entity | undefined;
  loadEntityContent?: (
    id: string,
    signal?: AbortSignal,
  ) => Promise<{ content?: string; lore?: string } | undefined>;
} {
  const isSameVaultSnapshot = () =>
    params.vaultSource.activeVaultId === params.vaultId &&
    params.vaultSource.entities === params.entitiesRef;

  const searchService: AISearchService = {
    search: (query, searchOptions) => {
      if (!isSameVaultSnapshot()) {
        return Promise.resolve([]);
      }
      return params.searchService.search(query, searchOptions);
    },
  };

  const getEntity = (id: string): Entity | undefined => {
    if (isSameVaultSnapshot() && params.vaultSource.entities?.[id]) {
      return params.vaultSource.entities[id];
    }
    return findSnapshotEntity(params.vaultSnapshot, id);
  };

  const loadEntityContent = params.vaultSource.loadEntityContent
    ? async (id: string, toolSignal?: AbortSignal) => {
        if (toolSignal?.aborted) {
          throw createAbortError("Vault tool execution aborted");
        }
        if (!isSameVaultSnapshot()) {
          return undefined;
        }
        await params.vaultSource.loadEntityContent!(id);
        if (toolSignal?.aborted || !isSameVaultSnapshot()) {
          return undefined;
        }
        const loaded = params.vaultSource.entities?.[id];
        return loaded
          ? { content: loaded.content, lore: loaded.lore }
          : undefined;
      }
    : undefined;

  return { searchService, getEntity, loadEntityContent };
}

/**
 * Re-validates candidate proposals against live vault state right before saving
 * so links or visibility changes added mid-flight never become proposals.
 */
export function filterPersistableProposals(params: {
  liveEntity: Entity;
  inboundConnections: VaultMinimal["inboundConnections"];
  entityId: string;
  history: Proposal[];
  proposals: Proposal[];
  liveEntities: Record<string, Entity> | undefined;
  vaultSnapshot: VaultMinimal;
}): Proposal[] {
  const liveExclusions = collectExcludedTargetIds(
    params.liveEntity,
    params.inboundConnections,
    params.entityId,
    params.history,
  );
  return params.proposals.filter((proposal) => {
    if (
      proposal.targetId === params.entityId ||
      liveExclusions.has(proposal.targetId)
    ) {
      return false;
    }
    if (!params.liveEntities) {
      return true;
    }
    const targetEntity = params.liveEntities[proposal.targetId];
    return Boolean(
      targetEntity &&
      isRetrievalEntityVisible(targetEntity, params.vaultSnapshot),
    );
  });
}

export function collectVisibleAvailableTargets(
  vault: VaultMinimal,
  excludeIds: ReadonlySet<string>,
): ConnectionTargetCandidate[] {
  const entities = vault.allEntities ?? Object.values(vault.entities ?? {});
  const targets: ConnectionTargetCandidate[] = [];

  for (let i = 0; i < entities.length; i++) {
    const candidate = entities[i];
    if (
      !excludeIds.has(candidate.id) &&
      isRetrievalEntityVisible(candidate, vault)
    ) {
      targets.push({ id: candidate.id, name: candidate.title });
    }
  }

  return targets;
}

/**
 * Runs bounded local vault tool calling (`maxRounds = 2`) for Connection Proposer
 * so the model can inspect existing neighbours and verify 2-hop candidate targets
 * before proposing deduplicated, visibility-compliant connections.
 */
export async function analyzeEntityConnectionsWithTools(
  options: AnalyzeConnectionsWithToolsOptions,
): Promise<Proposal[]> {
  if (options.signal?.aborted) {
    throw createAbortError();
  }

  if (!isRetrievalEntityVisible(options.entity, options.vault)) {
    return [];
  }

  const excludeIds = collectExcludedTargetIds(
    options.entity,
    options.vault.inboundConnections,
    options.entityId,
    options.history,
  );
  const availableTargets = collectVisibleAvailableTargets(
    options.vault,
    excludeIds,
  );
  const sourceText = options.analysisText?.trim()
    ? options.analysisText.trim()
    : getConsolidatedContext(options.entity, {
        isGuest: Boolean(options.vault.isGuest),
      });

  if (!sourceText.trim() || availableTargets.length === 0) {
    return [];
  }

  const existingConnections = collectVisibleExistingConnections(
    options.entity,
    options.vault,
  );
  const prompt = buildConnectionProposerPrompt({
    entityId: options.entityId,
    entityTitle: options.entity.title,
    content: sourceText,
    availableTargets,
    existingConnections,
  });

  const toolsPayload = [{ functionDeclarations: [...VAULT_TOOL_DECLARATIONS] }];

  let loopResult;
  try {
    loopResult = await runOracleToolLoop({
      initialMessages: [{ role: "user", content: prompt }],
      maxRounds: options.maxRounds ?? PROPOSER_MAX_TOOL_ROUNDS,
      maxToolResponseChars:
        options.maxToolResponseChars ?? PROPOSER_TOOL_CHAR_BUDGET,
      signal: options.signal,
      invokeModel: (messages, includeTools) =>
        options.generateToolTurn({
          apiKey: options.apiKey,
          modelName: options.modelName,
          systemInstruction: CONNECTION_PROPOSER_SYSTEM_INSTRUCTION,
          messages,
          tools: includeTools ? toolsPayload : undefined,
          guestMode: Boolean(options.vault.isGuest),
          signal: options.signal,
        }),
      executeTool: async (call, signal) => {
        try {
          return await executeVaultToolCall(call, {
            vault: options.vault,
            searchService: options.searchService,
            getEntity: options.getEntity,
            loadEntityContent: options.loadEntityContent,
            signal,
          });
        } catch (err) {
          if ((err as { name?: string })?.name === "AbortError") {
            throw err;
          }
          return {
            ok: false,
            name: call.name,
            entityIds: [],
            response: {
              error: err instanceof Error ? err.message : String(err),
            },
          };
        }
      },
    });
  } catch (err) {
    if (options.signal?.aborted) {
      throw createAbortError();
    }
    if (
      err instanceof Error &&
      err.message === "Oracle tool response budget exhausted"
    ) {
      return [];
    }
    throw err;
  }

  if (options.signal?.aborted) {
    throw createAbortError();
  }

  return parseAndResolveProposals(loopResult.text, {
    vaultId: options.vaultId,
    sourceId: options.entityId,
    availableTargets,
    excludedTargetIds: excludeIds,
    now: options.now,
  });
}
