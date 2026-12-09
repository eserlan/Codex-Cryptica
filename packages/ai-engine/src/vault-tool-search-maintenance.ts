import type { Entity } from "schema";
import type { VaultToolDependencies } from "./vault-tool-contract";
import { resolveLiveEntity } from "./vault-tool-entities";
import { assertNotAborted } from "./vault-tool-errors";
import {
  indexSingleDoc,
  removeDocFromIndex,
  type IncrementalPlayerSearchState,
} from "./vault-tool-search-index";
import { isEntityStampEqual } from "./vault-tool-search-stamps";
import { DEFAULT_MAX_SEARCH_ENTITIES_TO_EXAMINE } from "./vault-tool-search-state";

const DEFAULT_MAX_SEARCH_ENTITIES_TO_TOKENIZE = 512;
const DEFAULT_MAX_SEARCH_CHARS_TO_INDEX = 512_000;
const SEARCH_INDEX_YIELD_BATCH_SIZE = 64;

async function yieldBatchToEventLoop(
  deps: VaultToolDependencies,
): Promise<void> {
  if (deps.yieldBatch) {
    await deps.yieldBatch();
    return;
  }
  if (typeof MessageChannel === "function") {
    await new Promise<void>((resolve) => {
      const channel = new MessageChannel();
      channel.port1.onmessage = () => {
        channel.port1.close();
        channel.port2.close();
        resolve();
      };
      channel.port2.postMessage(null);
    });
    return;
  }
  await Promise.resolve();
}

interface SearchMaintainBudget {
  examined: number;
  tokenizedEntities: number;
  tokenizedChars: number;
  maxExamine: number;
  maxTokenizeEntities: number;
  maxTokenizeChars: number;
}

interface MutationRefreshPlan {
  skipCursorSweep: boolean;
  targetRevision: number | string | undefined;
}

function isBudgetExhausted(budget: SearchMaintainBudget): boolean {
  return (
    budget.examined >= budget.maxExamine ||
    budget.tokenizedEntities >= budget.maxTokenizeEntities ||
    budget.tokenizedChars >= budget.maxTokenizeChars
  );
}

function recordExaminedSlot(
  budget: SearchMaintainBudget,
  tokenizedChars: number,
): void {
  budget.examined += 1;
  if (tokenizedChars <= 0) return;
  budget.tokenizedEntities += 1;
  budget.tokenizedChars += tokenizedChars;
}

function planMutationRefresh(
  state: IncrementalPlayerSearchState,
  deps: VaultToolDependencies,
): MutationRefreshPlan {
  const delta = deps.resolveDirtyEntities?.(state.lastRevision);
  if (!delta) {
    return { skipCursorSweep: false, targetRevision: undefined };
  }
  if (delta.reset) {
    state.dirtySlots.clear();
    return { skipCursorSweep: false, targetRevision: delta.revision };
  }
  if (delta.dirtyIds) {
    for (const id of delta.dirtyIds) {
      const slot = state.idToSlot.get(id);
      if (slot !== undefined && slot < state.indexedCursor) {
        state.dirtySlots.add(slot);
      }
    }
  }
  return { skipCursorSweep: true, targetRevision: delta.revision };
}

function refreshSingleSlot(
  state: IncrementalPlayerSearchState,
  slot: number,
  current: Entity,
  budget: SearchMaintainBudget,
  deps: VaultToolDependencies,
): void {
  const existing = state.docs[slot];
  if (existing && isEntityStampEqual(current, existing.stamp)) {
    recordExaminedSlot(budget, 0);
    return;
  }
  if (existing) removeDocFromIndex(state, existing);
  const { tokenizedChars } = indexSingleDoc(state, slot, current, deps);
  recordExaminedSlot(budget, tokenizedChars);
}

async function drainDirtySlots(
  state: IncrementalPlayerSearchState,
  rawEntities: readonly Entity[],
  budget: SearchMaintainBudget,
  deps: VaultToolDependencies,
  maybeYield: () => Promise<void>,
): Promise<void> {
  for (const slot of state.dirtySlots) {
    if (isBudgetExhausted(budget)) break;
    assertNotAborted(deps.signal);
    state.dirtySlots.delete(slot);
    if (slot < 0 || slot >= state.indexedCursor || slot >= rawEntities.length) {
      continue;
    }
    const current = resolveLiveEntity(rawEntities[slot], deps.vault);
    refreshSingleSlot(state, slot, current, budget, deps);
    await maybeYield();
  }
}

async function advanceIncrementalCursor(
  state: IncrementalPlayerSearchState,
  rawEntities: readonly Entity[],
  budget: SearchMaintainBudget,
  deps: VaultToolDependencies,
  maybeYield: () => Promise<void>,
): Promise<void> {
  while (
    state.indexedCursor < rawEntities.length &&
    !isBudgetExhausted(budget)
  ) {
    assertNotAborted(deps.signal);
    const slot = state.indexedCursor;
    const current = resolveLiveEntity(rawEntities[slot], deps.vault);
    const { tokenizedChars } = indexSingleDoc(state, slot, current, deps);
    state.indexedCursor += 1;
    recordExaminedSlot(budget, tokenizedChars);
    await maybeYield();
  }
}

async function sweepRefreshCursor(
  state: IncrementalPlayerSearchState,
  rawEntities: readonly Entity[],
  budget: SearchMaintainBudget,
  deps: VaultToolDependencies,
  maybeYield: () => Promise<void>,
): Promise<boolean> {
  const totalIndexed = Math.min(state.indexedCursor, rawEntities.length);
  if (totalIndexed === 0 || isBudgetExhausted(budget)) {
    return totalIndexed === 0;
  }
  let checked = 0;
  while (checked < totalIndexed && !isBudgetExhausted(budget)) {
    assertNotAborted(deps.signal);
    const slot = state.refreshCursor % totalIndexed;
    state.refreshCursor = (slot + 1) % totalIndexed;
    checked += 1;
    const current = resolveLiveEntity(rawEntities[slot], deps.vault);
    refreshSingleSlot(state, slot, current, budget, deps);
    await maybeYield();
  }
  return checked >= totalIndexed;
}

function createSearchMaintainBudget(
  deps: VaultToolDependencies,
): SearchMaintainBudget {
  return {
    examined: 0,
    tokenizedEntities: 0,
    tokenizedChars: 0,
    maxExamine: Math.max(
      1,
      deps.maxSearchEntitiesToExamine ?? DEFAULT_MAX_SEARCH_ENTITIES_TO_EXAMINE,
    ),
    maxTokenizeEntities: Math.max(
      1,
      deps.maxSearchEntitiesToTokenize ??
        DEFAULT_MAX_SEARCH_ENTITIES_TO_TOKENIZE,
    ),
    maxTokenizeChars: Math.max(
      1,
      deps.maxSearchCharsToIndex ?? DEFAULT_MAX_SEARCH_CHARS_TO_INDEX,
    ),
  };
}

function createBatchYielder(deps: VaultToolDependencies): () => Promise<void> {
  let batchOps = 0;
  return async function maybeYield() {
    batchOps += 1;
    if (batchOps < SEARCH_INDEX_YIELD_BATCH_SIZE) return;
    batchOps = 0;
    await yieldBatchToEventLoop(deps);
    assertNotAborted(deps.signal);
  };
}

function commitRefreshRevision(
  state: IncrementalPlayerSearchState,
  plan: MutationRefreshPlan,
  backfillComplete: boolean,
  sweepComplete: boolean,
): void {
  if (
    plan.targetRevision !== undefined &&
    backfillComplete &&
    state.dirtySlots.size === 0 &&
    sweepComplete
  ) {
    state.lastRevision = plan.targetRevision;
  }
}

export async function maintainIncrementalIndex(
  state: IncrementalPlayerSearchState,
  rawEntities: readonly Entity[],
  deps: VaultToolDependencies,
): Promise<boolean> {
  const budget = createSearchMaintainBudget(deps);
  const maybeYield = createBatchYielder(deps);
  const plan = planMutationRefresh(state, deps);
  await drainDirtySlots(state, rawEntities, budget, deps, maybeYield);
  await advanceIncrementalCursor(state, rawEntities, budget, deps, maybeYield);

  const backfillComplete = state.indexedCursor >= rawEntities.length;
  let sweepComplete = plan.skipCursorSweep;
  if (backfillComplete && !plan.skipCursorSweep) {
    sweepComplete = await sweepRefreshCursor(
      state,
      rawEntities,
      budget,
      deps,
      maybeYield,
    );
  }
  commitRefreshRevision(state, plan, backfillComplete, sweepComplete);
  return !backfillComplete;
}
