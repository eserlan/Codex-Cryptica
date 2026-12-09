import type { Entity } from "schema";
import {
  DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
  type VaultToolDependencies,
  type VaultToolExecutionResult,
} from "./vault-tool-contract";
import { findEntityById } from "./vault-tool-entities";
import { assertNotAborted } from "./vault-tool-errors";
import { resolveToolId, toToolId } from "./vault-tool-handles";
import {
  MAX_TOOL_TITLE_CHARS,
  MAX_TOOL_TYPE_CHARS,
  pushUniqueText,
  truncateBounded,
} from "./vault-tool-output";
import {
  isAllowedEntity,
  isHiddenVaultEntity,
  isPlayerVisibleMode,
} from "./vault-tool-projection";

const MAX_CONNECTIONS_RESULT = 24;
const MAX_TOOL_LABEL_CHARS = 160;

interface VisibleConnectionEntry {
  id: string;
  title: string;
  type: string;
  label?: string;
}

interface ConnectionCandidate {
  targetId?: string;
  hidden?: boolean;
  label?: string;
}

interface InboundConnectionRecord {
  sourceId?: string;
  connection?: {
    hidden?: boolean;
    label?: string;
  };
}

function recordConnectionGmOnlyTexts(
  target: Entity,
  deps: VaultToolDependencies,
  rootHidden: boolean,
  hidden: boolean | undefined,
  label: string | undefined,
  gmOnlyTexts: string[],
): void {
  if (isPlayerVisibleMode(deps)) return;
  const targetHidden = isHiddenVaultEntity(target, deps.vault);
  if (targetHidden) pushUniqueText(gmOnlyTexts, target.title);
  if (rootHidden || hidden || targetHidden) {
    pushUniqueText(gmOnlyTexts, label);
  }
}

function resolveVisibleConnectionTarget(
  targetId: string | undefined,
  hidden: boolean | undefined,
  label: string | undefined,
  deps: VaultToolDependencies,
  seen: Set<string>,
  rootHidden: boolean,
  gmOnlyTexts: string[],
): VisibleConnectionEntry | null {
  const omitHidden = isPlayerVisibleMode(deps);
  if ((omitHidden && hidden) || !targetId || seen.has(targetId)) {
    return null;
  }
  const target = findEntityById(deps.vault, targetId);
  if (!isAllowedEntity(target, deps)) return null;
  seen.add(targetId);
  const boundedTitle = truncateBounded(target.title, MAX_TOOL_TITLE_CHARS);
  const boundedLabel = label
    ? truncateBounded(label, MAX_TOOL_LABEL_CHARS)
    : undefined;
  recordConnectionGmOnlyTexts(
    { ...target, title: boundedTitle },
    deps,
    rootHidden,
    hidden,
    boundedLabel,
    gmOnlyTexts,
  );
  return {
    id: toToolId(target.id, deps),
    title: boundedTitle,
    type: truncateBounded(target.type, MAX_TOOL_TYPE_CHARS),
    ...(boundedLabel ? { label: boundedLabel } : {}),
  };
}

function collectVisibleConnections<T>(
  items: readonly T[] | undefined,
  toCandidate: (item: T) => ConnectionCandidate,
  deps: VaultToolDependencies,
  seen: Set<string>,
  connections: VisibleConnectionEntry[],
  gmOnlyTexts: string[],
  rootHidden: boolean,
  budget: { remainingExamine: number; maxResults: number; truncated: boolean },
): void {
  if (!Array.isArray(items)) return;
  let index = 0;
  while (
    index < items.length &&
    budget.remainingExamine > 0 &&
    connections.length < budget.maxResults
  ) {
    assertNotAborted(deps.signal);
    budget.remainingExamine -= 1;
    const candidate = toCandidate(items[index]);
    index += 1;
    const visible = resolveVisibleConnectionTarget(
      candidate.targetId,
      candidate.hidden,
      candidate.label,
      deps,
      seen,
      rootHidden,
      gmOnlyTexts,
    );
    if (visible) connections.push(visible);
  }
  if (index < items.length) {
    budget.truncated = true;
  }
}

export function runGetConnections(
  args: { id: string },
  deps: VaultToolDependencies,
): VaultToolExecutionResult {
  assertNotAborted(deps.signal);
  const resolvedId = resolveToolId(args.id, deps);
  const entity = findEntityById(deps.vault, resolvedId);
  if (!isAllowedEntity(entity, deps)) {
    return {
      ok: false,
      name: "get_connections",
      entityIds: [],
      response: { error: "Not found" },
    };
  }

  const rootTitle = truncateBounded(entity.title, MAX_TOOL_TITLE_CHARS);
  const rootId = toToolId(entity.id, deps);
  const omitHidden = isPlayerVisibleMode(deps);
  const rootHidden = !omitHidden && isHiddenVaultEntity(entity, deps.vault);
  const gmOnlyTexts: string[] = [];
  if (rootHidden) pushUniqueText(gmOnlyTexts, rootTitle);

  const seen = new Set<string>([entity.id]);
  const connections: VisibleConnectionEntry[] = [];
  const budget = {
    remainingExamine: Math.max(
      0,
      deps.maxConnectionsToExamine ?? DEFAULT_MAX_CONNECTIONS_TO_EXAMINE,
    ),
    maxResults: MAX_CONNECTIONS_RESULT,
    truncated: false,
  };

  collectVisibleConnections(
    entity.connections,
    (connection) => ({
      targetId: connection.target,
      hidden: connection.hidden,
      label: connection.label,
    }),
    deps,
    seen,
    connections,
    gmOnlyTexts,
    rootHidden,
    budget,
  );
  const rawInbound = deps.vault.inboundConnections?.[entity.id];
  const inbound: readonly InboundConnectionRecord[] | undefined = Array.isArray(
    rawInbound,
  )
    ? rawInbound
    : undefined;
  collectVisibleConnections(
    inbound,
    (item) => ({
      targetId: item?.sourceId,
      hidden: item?.connection?.hidden,
      label: item?.connection?.label,
    }),
    deps,
    seen,
    connections,
    gmOnlyTexts,
    rootHidden,
    budget,
  );

  return {
    ok: true,
    name: "get_connections",
    entityIds: [rootId, ...connections.map((c) => c.id)],
    ...(gmOnlyTexts.length > 0 ? { gmOnlyTexts } : {}),
    response: {
      id: rootId,
      title: rootTitle,
      connections,
      ...(budget.truncated ? { truncated: true } : {}),
    },
  };
}
