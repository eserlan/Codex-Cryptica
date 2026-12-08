import {
  executeVaultToolCall,
  type AdventureOocService,
  type AdventureSummaryService,
  type AdventureTurnGenerationService,
  type AdventureVaultToolExecutor,
} from "@codex/ai-engine";
import { searchService } from "@codex/search-orchestrator";
import { oracleBridge } from "#lib/cloud-bridge/oracle-bridge.js";
import { vault } from "#lib/stores/vault.svelte.js";

let nextAdventureTurnRequestId = 0;

type GenerateTurn = AdventureTurnGenerationService["generate"];
type AdventureAIServices = Pick<
  typeof import("@codex/ai-engine"),
  | "adventureOocService"
  | "adventureSummaryService"
  | "adventureTurnGenerationService"
>;
type AdventureAILoader = () => Promise<AdventureAIServices>;
const loadAdventureAIServices: AdventureAILoader = async () => {
  await ensureAiSessionForWorker();
  return import("@codex/ai-engine");
};

async function ensureAiSessionForWorker(): Promise<void> {
  const { ensureAiSession } =
    await import("#lib/services/ai/session-bootstrap.js");
  await ensureAiSession();
}

export function defaultGenerationService(
  load: AdventureAILoader = loadAdventureAIServices,
): Pick<AdventureTurnGenerationService, "generate"> {
  return {
    generate: (request, options) => {
      if (oracleBridge.isReady) {
        const signal = options?.signal ?? request.signal;
        if (signal?.aborted) throw new DOMException("Cancelled", "AbortError");
        return ensureAiSessionForWorker().then(() =>
          generateWorkerTurn(request, options),
        );
      }
      return load().then(({ adventureTurnGenerationService }) =>
        adventureTurnGenerationService.generate(request, options),
      );
    },
  };
}

/** The story-notes call, in the worker when it is ready and on this thread otherwise. */
export function defaultSummaryService(
  load: AdventureAILoader = loadAdventureAIServices,
): Pick<AdventureSummaryService, "summarize"> {
  return {
    summarize: (request, options) => {
      if (!oracleBridge.isReady)
        return load().then(({ adventureSummaryService }) =>
          adventureSummaryService.summarize(request, options),
        );
      return dispatchAdventureWorker(
        "summary",
        request,
        options,
        (snapshot, requestId, workerOptions) =>
          oracleBridge.summarizeAdventure(snapshot, requestId, workerOptions),
      ) as ReturnType<AdventureSummaryService["summarize"]>;
    },
  };
}

/** Stateless OOC clarification call, in the worker when ready and on this thread otherwise. */
export function defaultOocService(
  load: AdventureAILoader = loadAdventureAIServices,
): Pick<AdventureOocService, "ask"> {
  return {
    ask: (request, options) => {
      if (!oracleBridge.isReady)
        return load().then(({ adventureOocService }) =>
          adventureOocService.ask(request, options),
        );
      return dispatchAdventureWorker(
        "ooc",
        request,
        options,
        (snapshot, requestId, workerOptions) =>
          oracleBridge.askAdventureOoc(snapshot, requestId, workerOptions),
      ) as ReturnType<AdventureOocService["ask"]>;
    },
  };
}

function dispatchAdventureWorker<
  Request,
  Options extends { signal?: AbortSignal },
  Result,
>(
  prefix: "summary" | "ooc",
  request: Request,
  options: Options | undefined,
  dispatch: (
    request: Request,
    requestId: string,
    options: Omit<Options, "signal">,
  ) => Promise<Result>,
): Promise<Result> {
  if (options?.signal?.aborted) throw abortReason(options.signal);
  return ensureAiSessionForWorker().then(() => {
    const signal = options?.signal;
    const { signal: _signal, ...workerOptions } = options ?? ({} as Options);
    const requestId = `${prefix}-${++nextAdventureTurnRequestId}`;
    const removeCancellation = forwardWorkerCancellation(requestId, signal);
    return dispatch(
      $state.snapshot(request) as Request,
      requestId,
      workerOptions as Omit<Options, "signal">,
    ).finally(removeCancellation);
  });
}

function generateWorkerTurn(
  ...[request, options]: Parameters<GenerateTurn>
): ReturnType<GenerateTurn> {
  // Signals and callbacks cannot be structured-cloned across Comlink.
  const signal = options?.signal ?? request.signal;
  const { signal: _signal, ...workerOptions } = options ?? {};
  const {
    onNarration,
    executeVaultTool,
    onToolStatus,
    signal: _requestSignal,
    ...cloneableRequest
  } = request;
  const workerRequest = $state.snapshot(cloneableRequest);
  const requestId = String(++nextAdventureTurnRequestId);
  const removeCancellation = forwardWorkerCancellation(requestId, signal);
  const boundVaultTool = executeVaultTool
    ? (call: { name: string; args?: Record<string, unknown> }) =>
        executeVaultTool(call, signal)
    : undefined;
  return oracleBridge
    .generateAdventureTurn(
      workerRequest,
      requestId,
      workerOptions,
      onNarration,
      boundVaultTool,
      onToolStatus,
    )
    .finally(removeCancellation) as ReturnType<GenerateTurn>;
}

function forwardWorkerCancellation(
  requestId: string,
  signal?: AbortSignal,
): () => void {
  const cancelWorkerRequest = () => {
    if (!oracleBridge.isReady) return;
    void oracleBridge.cancelAdventureTurn(requestId).catch(() => {});
  };
  const removeCancellation = () =>
    signal?.removeEventListener("abort", cancelWorkerRequest);
  signal?.addEventListener("abort", cancelWorkerRequest, { once: true });
  if (signal?.aborted) {
    removeCancellation();
    throw new DOMException("Cancelled", "AbortError");
  }
  return removeCancellation;
}

/** Advance remote conversation history only after a local adventure save. */
export async function confirmDefaultGenerationInteraction(
  sessionId: string,
  revision?: number,
) {
  return oracleBridge.isReady
    ? oracleBridge.confirmAdventureInteraction(sessionId, revision)
    : loadAdventureAIServices().then(({ adventureTurnGenerationService }) =>
        adventureTurnGenerationService.confirmInteraction(sessionId, revision),
      );
}

export async function clearDefaultGenerationInteraction(sessionId: string) {
  return oracleBridge.isReady
    ? oracleBridge.clearAdventureInteraction(sessionId)
    : loadAdventureAIServices().then(({ adventureTurnGenerationService }) =>
        adventureTurnGenerationService.clearInteraction(sessionId),
      );
}

export function defaultExecuteVaultTool(): AdventureVaultToolExecutor {
  return (call, signal) =>
    executeVaultToolCall(call, {
      vault: {
        activeVaultId: vault.activeVaultId ?? undefined,
        selectedEntityId: vault.selectedEntityId,
        entities: vault.entities,
        allEntities: vault.allEntities,
        inboundConnections: vault.inboundConnections,
        defaultVisibility: vault.defaultVisibility,
        isGuest: vault.isGuest,
      },
      searchService,
      signal,
      getEntity: (id) => {
        const entity = vault.entities?.[id];
        if (!entity) return undefined;
        return {
          ...entity,
          aliases: entity.aliases
            ? $state.snapshot(entity.aliases).slice(0, 16)
            : [],
          content: entity.content?.slice(0, 8_000) ?? "",
          lore: entity.lore?.slice(0, 8_000),
          connections: entity.connections
            ? $state.snapshot(entity.connections).slice(0, 24)
            : [],
        };
      },
      loadEntityContent: async (id, toolSignal) => {
        if (toolSignal?.aborted) {
          const error = new Error("Vault tool execution aborted");
          error.name = "AbortError";
          throw error;
        }
        const vaultId = vault.activeVaultId;
        const entitiesRef = vault.entities;
        await vault.loadEntityContent?.(id);
        if (toolSignal?.aborted) return undefined;
        if (vault.activeVaultId !== vaultId || vault.entities !== entitiesRef) {
          return undefined;
        }
        const loaded = vault.entities?.[id];
        return loaded
          ? { content: loaded.content, lore: loaded.lore }
          : undefined;
      },
    });
}

export function isAbort(cause: unknown, signal?: AbortSignal): boolean {
  return Boolean(
    signal?.aborted ||
    (cause instanceof DOMException && cause.name === "AbortError"),
  );
}

export function abortReason(signal: AbortSignal): unknown {
  return signal.reason ?? new DOMException("Cancelled", "AbortError");
}
