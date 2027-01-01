import type { Connection, Entity } from "schema";
import type {
  AdventureMaterialisationPlan,
  MaterialisationError,
  MaterialisationWarning,
  PlanOptions,
} from "@codex/adventure-engine/materialiser";
import type {
  VaultScopedEntityCommitParams,
  VaultScopedEntityCommitResult,
} from "#lib/stores/vault/entity-persistence.js";
import type { VaultScopedDeleteResult } from "#lib/stores/vault/vault-scoped-delete.js";

export interface AddedLabelRecord {
  entityId: string;
  labels: string[];
}

export interface BatchConnectionInput {
  targetId: string;
  type: string;
  label?: string;
  /** Drawn for the GM, never shown to players. */
  gmOnly?: boolean;
}

export interface MaterialiserEntitySnapshot {
  id?: string;
  type?: string;
  title?: string;
  kind?: string;
  aliases?: readonly string[];
  labels?: readonly string[];
  parent?: string;
  visibility?: "visible" | "hidden";
  _path?: string | string[];
  connections?: ReadonlyArray<{
    target: string;
    type: string;
    label?: string;
    strength?: number;
    hidden?: boolean;
    gmOnly?: boolean;
  }>;
  adventureSource?: Entity["adventureSource"];
}

export type RevertLabelInVaultFn = (
  vaultId: string,
  entityId: string,
  labels: readonly string[],
) => Promise<boolean>;

export interface AdventureMaterialiserVaultGateway {
  activeVaultId?: string | null;
  entities?: Record<string, MaterialiserEntitySnapshot>;
  createEntity(
    type: Entity["type"],
    title: string,
    initialData?: Partial<Entity>,
  ): Promise<string | { id: string }>;
  addConnection(
    sourceId: string,
    targetId: string,
    type: string,
    label?: string,
    strength?: number,
    options?: { gmOnly?: boolean },
  ): Promise<unknown>;
  addConnectionsForSource?: (
    sourceId: string,
    connections: readonly BatchConnectionInput[],
  ) => Promise<boolean>;
  bulkDelete(
    ids: string[],
    expectedVaultId?: string,
  ): Promise<VaultScopedDeleteResult>;
  deleteInVault?: (
    vaultId: string,
    ids: string[],
  ) => Promise<VaultScopedDeleteResult>;
  getSpecificVaultHandle?: (
    vaultId: string,
  ) => Promise<FileSystemDirectoryHandle | undefined>;
  commitEntityConditionally?: (
    params: Omit<VaultScopedEntityCommitParams, "applyInMemory">,
  ) => Promise<VaultScopedEntityCommitResult>;
  updateEntity?: (
    id: string,
    updates: { labels?: string[]; connections?: Connection[] },
  ) => Promise<boolean>;
  removeLabel?: (id: string, label: string) => Promise<boolean>;
  flushPendingSaves?: (timeoutMs?: number) => Promise<void>;
}

export interface ApplyMaterialisationOptions {
  vault?: AdventureMaterialiserVaultGateway;
  requestVaultId?: string | null;
  getActiveVaultId?: () => string | null;
  signal?: AbortSignal;
  beforeWrite?: () => void;
  revertLabelInVault?: RevertLabelInVaultFn;
}

export interface ApplyMaterialisationResult {
  rootEntityId: string;
  adventureLabel: string;
  createdEntityIds: string[];
  reusedEntityIds: string[];
  nodeIdMap: Record<string, string>;
  addedLabels: AddedLabelRecord[];
  edgesCreated: number;
  edgesSkipped: number;
}

export type MaterialiseAdventureResult =
  | {
      ok: true;
      plan: AdventureMaterialisationPlan;
      applied: ApplyMaterialisationResult;
    }
  | {
      ok: false;
      errors: MaterialisationError[];
      warnings: MaterialisationWarning[];
    };

export interface MaterialiseAdventureOptions
  extends ApplyMaterialisationOptions, Omit<PlanOptions, "existingEntities"> {
  existingEntities?: PlanOptions["existingEntities"];
}

export interface AdventureGraphMaterialiserDeps {
  vault?: AdventureMaterialiserVaultGateway;
  getDefaultVault?: () => Promise<AdventureMaterialiserVaultGateway>;
  loadMaterialiser?: () => Promise<
    typeof import("@codex/adventure-engine/materialiser")
  >;
}

export class IncompleteMaterialisationRollbackError extends Error {
  readonly expectedVaultId: string | null;
  readonly remainingCreatedIds: string[];
  readonly unrevertedLabelEntityIds: string[];

  constructor(params: {
    message: string;
    expectedVaultId: string | null;
    remainingCreatedIds: string[];
    unrevertedLabelEntityIds: string[];
    cause?: unknown;
  }) {
    super(
      params.message,
      params.cause !== undefined ? { cause: params.cause } : undefined,
    );
    this.name = "IncompleteMaterialisationRollbackError";
    this.expectedVaultId = params.expectedVaultId;
    this.remainingCreatedIds = [...params.remainingCreatedIds];
    this.unrevertedLabelEntityIds = [...params.unrevertedLabelEntityIds];
  }
}
