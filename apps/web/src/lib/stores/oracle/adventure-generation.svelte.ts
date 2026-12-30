import {
  createVaultToolHandleRegistry,
  executeVaultToolCall,
  hasSearchablePlayerSafeEntities,
  type AISearchService,
  type AdventureOocService,
  type AdventureSummaryService,
  type AdventureTurnGenerationService,
  type AdventureVaultToolExecutor,
  type VaultToolMutationDelta,
  type VaultToolTemporalPolicy,
} from "@codex/ai-engine";
import type { AdventureSession } from "@codex/adventure-engine";
import type { WorldCalendar } from "chronology-engine";
import type { Entity } from "schema";
import { oracleBridge } from "#lib/cloud-bridge/oracle-bridge.js";
import {
  classifyEntityAt,
  formatEntityPeriodDate,
} from "#lib/services/adventure/temporal-world-context.js";
import { calendarStore } from "#lib/stores/calendar.svelte.js";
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
const ensureAiSessionForWorker = async () =>
  (await import("#lib/services/ai/session-bootstrap.js")).ensureAiSession();
const loadAdventureAIServices: AdventureAILoader = async () => {
  await ensureAiSessionForWorker();
  return import("@codex/ai-engine");
};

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

const ADVENTURE_ENTITY_CONTENT_CHARS = 8_000;
// Keep one character past the sanitize boundary so vault-tools detects pre-sanitization truncation.
const ADVENTURE_ENTITY_PRE_SANITIZE_CHARS = 64_001;
const ADVENTURE_CONNECTIONS_TO_EXAMINE = 200;
const ADVENTURE_ENTITY_TITLE_CHARS = 240;
const ADVENTURE_ENTITY_TYPE_CHARS = 80;
const ADVENTURE_ENTITY_ALIAS_CHARS = 120;

export interface AdventureVaultToolSource {
  activeVaultId?: string | null;
  isInitialized?: boolean;
  selectedEntityId?: string | null;
  entities?: Record<string, Entity>;
  allEntities?: Entity[];
  inboundConnections?: Record<string, unknown>;
  defaultVisibility?: "visible" | "hidden";
  isGuest?: boolean;
  loadEntityContent?: (id: string) => Promise<unknown>;
  isContentLoaded?: (id: string) => boolean;
  getMutationDeltaSince?: (
    sinceRevision?: string | number,
  ) => VaultToolMutationDelta | undefined;
}

function snapshotVaultIdentity(source: AdventureVaultToolSource): unknown {
  return source.isGuest
    ? (source.allEntities ?? source.entities)
    : (source.entities ?? source.allEntities);
}

function assertVaultCurrent(
  boundVaultId: string | undefined,
  boundEntitiesRef: unknown,
  vaultSource: AdventureVaultToolSource,
  signal?: AbortSignal,
): void {
  if (signal?.aborted) throw abortReason(signal);
  const message =
    vaultSource.isInitialized === false
      ? "Active vault became unavailable during adventure generation"
      : boundVaultId !== undefined && vaultSource.activeVaultId !== boundVaultId
        ? "Active vault changed during adventure generation"
        : boundEntitiesRef !== undefined &&
            snapshotVaultIdentity(vaultSource) !== boundEntitiesRef
          ? "Vault snapshot changed during adventure generation"
          : null;
  if (message) throw new DOMException(message, "AbortError");
}

function projectBoundedEntity(entity: Entity | undefined): Entity | undefined {
  if (!entity) return undefined;
  return {
    ...entity,
    title: entity.title.slice(0, ADVENTURE_ENTITY_TITLE_CHARS),
    type: entity.type.slice(0, ADVENTURE_ENTITY_TYPE_CHARS),
    aliases: entity.aliases
      ? entity.aliases
          .slice(0, 16)
          .map((alias) => alias.slice(0, ADVENTURE_ENTITY_ALIAS_CHARS))
      : [],
    content:
      entity.content?.slice(0, ADVENTURE_ENTITY_PRE_SANITIZE_CHARS) ?? "",
    lore: undefined,
    connections: [],
  };
}

function hasVerifiedEntityContent(
  vaultSource: AdventureVaultToolSource,
  id: string,
  loaded: (Entity & { contentLoaded?: boolean }) | undefined,
): loaded is Entity & { contentLoaded?: boolean } {
  if (!loaded || loaded.contentLoaded === false) return false;
  if (vaultSource.isContentLoaded && !vaultSource.isContentLoaded(id)) {
    return false;
  }
  return true;
}

function createVaultContentLoader(
  boundVaultId: string | undefined,
  boundEntitiesRef: unknown,
  vaultSource: AdventureVaultToolSource,
) {
  if (!vaultSource.loadEntityContent) return undefined;
  return async (id: string, toolSignal?: AbortSignal) => {
    assertVaultCurrent(boundVaultId, boundEntitiesRef, vaultSource, toolSignal);
    const directResult = await vaultSource.loadEntityContent!(id);
    assertVaultCurrent(boundVaultId, boundEntitiesRef, vaultSource, toolSignal);
    if (
      directResult &&
      typeof directResult === "object" &&
      ("content" in directResult || "lore" in directResult)
    ) {
      if (
        "contentLoaded" in directResult &&
        (directResult as { contentLoaded?: boolean }).contentLoaded === false
      ) {
        return undefined;
      }
      const { content } = directResult as { content?: string };
      return {
        ...(typeof content === "string"
          ? { content: content.slice(0, ADVENTURE_ENTITY_PRE_SANITIZE_CHARS) }
          : {}),
      };
    }
    const loaded = vaultSource.entities?.[id] as
      | (Entity & { contentLoaded?: boolean })
      | undefined;
    if (!hasVerifiedEntityContent(vaultSource, id, loaded)) {
      return undefined;
    }
    return {
      content: loaded.content?.slice(0, ADVENTURE_ENTITY_PRE_SANITIZE_CHARS),
    };
  };
}

function buildTemporalPolicy(
  session: AdventureSession | undefined,
  getCalendar: () => WorldCalendar,
): VaultToolTemporalPolicy | undefined {
  const periodDate =
    session?.worldEntry?.at ?? session?.historicalAnchor?.startDate;
  if (!periodDate) return undefined;
  const elapsedMinutes = session?.worldTime?.elapsedMinutes ?? 0;
  const calendar = getCalendar();
  return {
    cacheKey: `${JSON.stringify(periodDate)}|${elapsedMinutes}|${calendar.revision ?? 1}|${calendar.presentYear ?? ""}`,
    classifyEntity: (entity) =>
      classifyEntityAt(entity, periodDate, calendar, elapsedMinutes),
    formatEntityDate: (entity, applicability) =>
      formatEntityPeriodDate(entity, calendar, applicability),
  };
}

export function isAdventureVaultCurrent(vaultId: string): boolean {
  if (vault.activeVaultId == null && !vault.isInitialized) return true;
  return vault.activeVaultId === vaultId && vault.isInitialized;
}

function createTurnDeltaResolver(
  vaultSource: AdventureVaultToolSource,
  turnScopeId: number,
  loadedIdsDuringTurn: Set<string>,
): (sinceRevision?: string | number) => VaultToolMutationDelta | undefined {
  if (vaultSource.getMutationDeltaSince) {
    return (sinceRevision) => vaultSource.getMutationDeltaSince!(sinceRevision);
  }
  const prefix = `turn-${turnScopeId}:`;
  return (sinceRevision) => {
    const revision = `${prefix}${loadedIdsDuringTurn.size}`;
    if (sinceRevision === revision) {
      return { revision, unchanged: true };
    }
    if (typeof sinceRevision === "string" && sinceRevision.startsWith(prefix)) {
      return { revision, dirtyIds: new Set(loadedIdsDuringTurn) };
    }
    return { revision, reset: true };
  };
}

export function createAdventureVaultToolExecutor(
  expectedVaultId?: string,
  vaultSource: AdventureVaultToolSource = vault,
  _search: AISearchService | null = null,
  authorizedEntityIds?: ReadonlySet<string>,
  session?: AdventureSession,
  getCalendar: () => WorldCalendar = () => calendarStore.getSnapshot().config,
): AdventureVaultToolExecutor {
  const boundVaultId =
    expectedVaultId ?? vaultSource.activeVaultId ?? undefined;
  const boundEntitiesRef = snapshotVaultIdentity(vaultSource);
  const boundIsGuest = Boolean(vaultSource.isGuest);
  const idHandles = createVaultToolHandleRegistry();
  const temporalPolicy = buildTemporalPolicy(session, getCalendar);
  const loadedIdsDuringTurn = new Set<string>();
  const resolveDirtyEntities = createTurnDeltaResolver(
    vaultSource,
    ++nextAdventureTurnRequestId,
    loadedIdsDuringTurn,
  );
  const baseLoader = createVaultContentLoader(
    boundVaultId,
    boundEntitiesRef,
    vaultSource,
  );
  const loadEntityContent = baseLoader
    ? async (id: string, toolSignal?: AbortSignal) => {
        loadedIdsDuringTurn.add(id);
        return baseLoader(id, toolSignal);
      }
    : undefined;

  return async (call, signal) => {
    assertVaultCurrent(boundVaultId, boundEntitiesRef, vaultSource, signal);
    const allEntities = vaultSource.allEntities;
    const result = await executeVaultToolCall(call, {
      vault: {
        activeVaultId: boundVaultId,
        selectedEntityId: vaultSource.selectedEntityId ?? null,
        entities: vaultSource.entities ?? {},
        ...(allEntities ? { allEntities } : {}),
        inboundConnections: vaultSource.inboundConnections ?? {},
        defaultVisibility: vaultSource.defaultVisibility ?? "visible",
        isGuest: boundIsGuest,
      },
      signal,
      secrecyPolicy: "player-visible",
      ...(authorizedEntityIds ? { authorizedEntityIds } : {}),
      ...(temporalPolicy ? { temporalPolicy } : {}),
      ...(vaultSource.getMutationDeltaSince
        ? { vaultCacheKey: vaultSource }
        : {}),
      resolveDirtyEntities,
      idHandles,
      maxEntityContentChars: ADVENTURE_ENTITY_CONTENT_CHARS,
      maxConnectionsToExamine: ADVENTURE_CONNECTIONS_TO_EXAMINE,
      getEntity: (id) => projectBoundedEntity(vaultSource.entities?.[id]),
      loadEntityContent,
    });
    assertVaultCurrent(boundVaultId, boundEntitiesRef, vaultSource, signal);
    return result;
  };
}

export function createEligibleAdventureVaultToolExecutor(
  expectedVaultId?: string,
  vaultSource: AdventureVaultToolSource = vault,
  authorizedEntityIds?: ReadonlySet<string>,
  session?: AdventureSession,
  getCalendar: () => WorldCalendar = () => calendarStore.getSnapshot().config,
): AdventureVaultToolExecutor | undefined {
  if (
    vaultSource.isInitialized === false ||
    (expectedVaultId !== undefined &&
      vaultSource.activeVaultId !== expectedVaultId)
  )
    return undefined;
  const entities = vaultSource.allEntities?.length
    ? vaultSource.allEntities
    : Object.values(vaultSource.entities ?? {});
  const eligible = hasSearchablePlayerSafeEntities(entities, {
    defaultVisibility: vaultSource.defaultVisibility ?? "visible",
    authorizedEntityIds,
    temporalPolicy: buildTemporalPolicy(session, getCalendar),
    liveEntities: vaultSource.entities,
  });
  return eligible
    ? createAdventureVaultToolExecutor(
        expectedVaultId,
        vaultSource,
        null,
        authorizedEntityIds,
        session,
        getCalendar,
      )
    : undefined;
}

export const defaultExecuteVaultTool = (
  expectedVaultId?: string,
  session?: AdventureSession,
): AdventureVaultToolExecutor =>
  createAdventureVaultToolExecutor(
    expectedVaultId,
    vault,
    null,
    undefined,
    session,
  );

export const defaultExecuteVaultToolIfEligible = (
  expectedVaultId?: string,
  session?: AdventureSession,
): AdventureVaultToolExecutor | undefined =>
  createEligibleAdventureVaultToolExecutor(
    expectedVaultId,
    vault,
    undefined,
    session,
  );

export const isAbort = (cause: unknown, signal?: AbortSignal): boolean =>
  Boolean(
    signal?.aborted ||
    (cause instanceof DOMException && cause.name === "AbortError"),
  );

export const abortReason = (signal: AbortSignal): unknown =>
  signal.reason ?? new DOMException("Cancelled", "AbortError");
