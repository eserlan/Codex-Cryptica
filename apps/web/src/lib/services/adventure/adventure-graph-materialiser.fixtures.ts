import { vi } from "vitest";
import type {
  AdventureMaterialisationPlan,
  PlannedConnectionEdge,
  PlannedEntityNode,
  ReusedEntityPlan,
} from "@codex/adventure-engine/materialiser";
import {
  applyAdventureMaterialisationPlan,
  type AdventureMaterialiserVaultGateway,
  type MaterialiserEntitySnapshot,
} from "./adventure-graph-materialiser";

export const LBL = "adventure:the-sunken-keep";
const EMPTY: string[] = [];
const SRC = {
  packageId: "pkg-1",
  packageVersion: "1.0.0",
  packageHash: "hash-1",
  actorIds: EMPTY,
  encounterIds: EMPTY,
  sourceTitle: "Keep",
  sourceFormat: "adventure-json/v1" as const,
  adventureLabel: LBL,
};

export const mkEntity = (
  id: string,
  title: string,
  labels: string[],
  extra: Partial<MaterialiserEntitySnapshot> = {},
): MaterialiserEntitySnapshot => ({
  id,
  type: "character",
  title,
  labels,
  ...extra,
});

function mkNode(
  nodeKey: string,
  title: string,
  extra: Partial<PlannedEntityNode> = {},
): PlannedEntityNode {
  const [rawRole, sourceId = nodeKey] = nodeKey.split(":");
  const role = rawRole as PlannedEntityNode["role"];
  return {
    nodeKey,
    sourceId,
    role,
    type: extra.type ?? (role === "location" ? "location" : "note"),
    title,
    content: "Body",
    lore: "",
    labels: [LBL],
    aliases: EMPTY,
    visibility: "visible",
    adventureSource: { ...SRC, sourceId, sourceRole: role },
    ...extra,
  };
}

export const mkEdge = (
  sourceNodeKey: string,
  targetNodeKey: string,
  type: PlannedConnectionEdge["type"],
  label: string,
  hidden = false,
  targetEntityId?: string,
): PlannedConnectionEdge => ({
  sourceNodeKey,
  targetNodeKey,
  targetSourceId: targetNodeKey.split(":")[1] ?? targetNodeKey,
  ...(targetEntityId ? { targetEntityId } : {}),
  type,
  label,
  hidden,
  dedupeKey: `${targetNodeKey}::${type}::${label}`,
});

const mkReused = (
  entityId: string,
  sourceId: string,
  title: string,
): ReusedEntityPlan => ({
  sourceId,
  nodeKey: `actor:${sourceId}`,
  role: "actor",
  entityId,
  title,
  type: "character",
  matchStatus: "reuse-confirmed",
  needsAdventureLabel: true,
  labelsToAdd: [LBL],
  isHidden: false,
});

const BASE_NODES: PlannedEntityNode[] = [
  mkNode("root:root", "Keep", {
    kind: "adventure",
    lore: "GM",
    labels: [LBL, "hidden"],
    visibility: "hidden",
  }),
  mkNode("scene:s1", "Gate", {
    kind: "scene",
    parentNodeKey: "root:root",
    labels: [LBL, "hidden"],
    visibility: "hidden",
  }),
  mkNode("location:in", "Inner", { parentNodeKey: "location:out" }),
  mkNode("location:out", "Outer", { parentNodeKey: "root:root" }),
];

const BASE_EDGES: PlannedConnectionEdge[] = [
  mkEdge("root:root", "scene:s1", "related_to", "starts with", true),
  mkEdge("scene:s1", "location:in", "located_in", "set in", false),
];

const BASE_SUMMARY = {
  createdCount: 4,
  reusedCount: 0,
  edgeCount: 2,
  ambiguityCount: 0,
  warningCount: 0,
  hiddenCount: 2,
};

export const makePlan = (
  ov: Partial<AdventureMaterialisationPlan> = {},
): AdventureMaterialisationPlan => ({
  ...SRC,
  rootNodeKey: "root:root",
  snapshotMode: "embedded",
  nodes: BASE_NODES,
  edges: BASE_EDGES,
  reusedEntities: [],
  matchDecisions: [],
  ambiguities: [],
  warnings: [],
  summary: BASE_SUMMARY,
  ...ov,
});

export function createVault(
  initialVaultId: string | null = "vault-a",
  initialEntities: Record<string, MaterialiserEntitySnapshot> = {},
) {
  let activeVaultId = initialVaultId;
  const vaults: Record<string, Record<string, MaterialiserEntitySnapshot>> = {
    [initialVaultId ?? "default"]: { ...initialEntities },
  };
  let seq = 0;
  const ensure = (id: string | null) => (vaults[id ?? "default"] ??= {});
  const spies = {
    createEntity: vi.fn(async (type, title, d = {}) => {
      const id = `created-${++seq}-${type}`;
      ensure(activeVaultId)[id] = {
        ...d,
        id,
        type,
        title,
        labels: [...(d.labels ?? [])],
        aliases: [...(d.aliases ?? [])],
        connections: [],
        _path: [`folder/${id}.md`],
      };
      return id;
    }),
    addConnection: vi.fn(
      async (sId, tId, type, label, _s, opts?: { hidden?: boolean }) => {
        const src = ensure(activeVaultId)[sId];
        if (!src) return false;
        const edge = {
          target: tId,
          type,
          label,
          ...(opts?.hidden ? { hidden: true } : {}),
        };
        src.connections = [...(src.connections ?? []), edge];
        return true;
      },
    ),
    bulkDelete: vi.fn(async (ids: string[]) => {
      const store = ensure(activeVaultId);
      for (const id of ids) delete store[id];
      return { failedIds: [], cancelledIds: [] };
    }),
    updateEntity: vi.fn(
      async (
        id: string,
        updates: {
          labels?: string[];
          connections?: MaterialiserEntitySnapshot["connections"];
        },
      ) => {
        const store = ensure(activeVaultId);
        if (!store[id]) return false;
        store[id] = { ...store[id], ...updates };
        return true;
      },
    ),
    flushPendingSaves: vi.fn(async () => {}),
  };
  const gateway: AdventureMaterialiserVaultGateway = {
    get activeVaultId() {
      return activeVaultId;
    },
    get entities() {
      return ensure(activeVaultId);
    },
    ...spies,
  };
  const setVault = (next: string | null) => {
    activeVaultId = next;
    ensure(next);
  };
  const enableDeleteInVault = () => {
    const fn = vi.fn(async (vaultId: string, ids: string[]) => {
      for (const id of ids) delete vaults[vaultId]?.[id];
      return { failedIds: [], cancelledIds: [] };
    });
    gateway.deleteInVault = fn;
    return fn;
  };
  const enableConditionalCommit = () => {
    type CommitFn = NonNullable<
      AdventureMaterialiserVaultGateway["commitEntityConditionally"]
    >;
    const fn = vi.fn<CommitFn>(async (params) => {
      const entity = ensure(activeVaultId)[
        params.entityId
      ] as unknown as Parameters<typeof params.prepare>[0];
      const res = await params.prepare(entity);
      if (!res.ok) return { status: "aborted", reason: res.reason };
      ensure(activeVaultId)[params.entityId] = res.next;
      return { status: "saved", entity: res.next };
    });
    gateway.getSpecificVaultHandle = vi.fn(
      async () => ({}) as FileSystemDirectoryHandle,
    );
    gateway.commitEntityConditionally = fn;
    return fn;
  };
  const interceptSecondCreate = (afterSecond: () => void) => {
    const orig = spies.createEntity.getMockImplementation()!;
    spies.createEntity
      .mockImplementationOnce(orig)
      .mockImplementationOnce(async (t, title, d) => {
        const id = await orig(t, title, d);
        afterSecond();
        return id;
      });
  };
  const setupOneLabelThen = (onSecond: () => boolean) => {
    spies.updateEntity
      .mockImplementationOnce(async (id, updates) => {
        vaults["vault-a"]![id] = { ...vaults["vault-a"]![id], ...updates };
        return true;
      })
      .mockImplementationOnce(async () => onSecond());
  };
  return {
    gateway,
    vaults,
    setVault,
    enableDeleteInVault,
    enableConditionalCommit,
    interceptSecondCreate,
    setupOneLabelThen,
    spies,
  };
}

export const makeReusedPlan = (
  nCount: number,
  eCount: number,
  extraReused = true,
) =>
  makePlan({
    nodes: BASE_NODES.slice(0, nCount),
    edges: BASE_EDGES.slice(0, eCount),
    reusedEntities: extraReused
      ? [mkReused("r1", "n1", "Mara"), mkReused("r2", "l1", "Dock")]
      : [mkReused("r1", "n1", "Mara")],
  });

export const apply = (
  plan: AdventureMaterialisationPlan,
  v: ReturnType<typeof createVault>,
  signal?: AbortSignal,
) => applyAdventureMaterialisationPlan(plan, { vault: v.gateway, signal });

export function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

export async function startDeferredHandleCase(concurrentLabels: string[]) {
  const v = createVault("vault-a", { r1: mkEntity("r1", "Mara", ["ally"]) });
  v.enableConditionalCommit();
  const gate = deferred<FileSystemDirectoryHandle | undefined>();
  const getHandle = vi.fn(() => gate.promise);
  v.gateway.getSpecificVaultHandle = getHandle;
  const pending = apply(makeReusedPlan(1, 0, false), v);
  await vi.waitFor(() => {
    if (getHandle.mock.calls.length !== 1) throw new Error("waiting");
  });
  v.vaults["vault-a"]!.r1!.labels = concurrentLabels;
  return { v, pending, resolve: gate.resolve };
}
