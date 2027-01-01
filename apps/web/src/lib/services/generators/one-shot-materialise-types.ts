import type {
  AdventureMaterialisationPlan,
  ExistingEntitySummary,
  MaterialisationErrorCode,
  MaterialisationWarning,
} from "@codex/adventure-engine/materialiser";
import type { AdventureGraphMaterialiser } from "#lib/services/adventure/adventure-graph-materialiser.js";
import type {
  AddedLabelRecord,
  AdventureMaterialiserVaultGateway,
} from "#lib/services/adventure/adventure-graph-materialiser-types.js";
import type { OneShotSaveChoices } from "./one-shot-save-choices";

export interface OneShotMaterialiseChoices {
  noteTitle?: string;
  gmOnly?: boolean;
  parentId?: string | null;
  confirmedReuse?: Record<string, string>;
  packageId?: string | null;
  sourceTicked?: boolean;
  sourceLabel?: string;
  requestVaultId?: string | null;
  getActiveVaultId?: () => string | null;
  signal?: AbortSignal;
}

export interface OneShotParentCandidate {
  id: string;
  title: string;
  type: string;
  visibility?: "visible" | "hidden";
}

export interface OneShotMaterialiseSource {
  entityId: string;
  entityType: string;
}

export interface OneShotMaterialiseOutcome {
  rootEntityId: string;
  rootTitle: string;
  adventureLabel: string;
  packageId: string;
  packageHash: string;
  createdCount: number;
  reusedCount: number;
  edgesCreated: number;
  edgesSkipped: number;
  hiddenCount: number;
  warnings: MaterialisationWarning[];
  reusedEntityIds: string[];
  createdEntityIds: string[];
  addedLabels?: ReadonlyArray<AddedLabelRecord>;
}

export type OneShotMaterialiseErrorCode =
  | MaterialisationErrorCode
  | "INVALID_PARENT";

export interface OneShotMaterialiseError {
  code: OneShotMaterialiseErrorCode;
  message: string;
  path?: string;
  entityId?: string;
}

export type OneShotMaterialisePlanResult =
  | { ok: true; plan: AdventureMaterialisationPlan }
  | {
      ok: false;
      errors: OneShotMaterialiseError[];
      warnings: MaterialisationWarning[];
    };

export type MaterialiserModuleLoader = () => Promise<
  typeof import("@codex/adventure-engine/materialiser")
>;

export interface OneShotMaterialiseDeps {
  loadMaterialiser?: MaterialiserModuleLoader;
  materialiser?: Pick<AdventureGraphMaterialiser, "applyPlan">;
}

export interface BuildOneShotMaterialisePlanOptions {
  existingEntities: readonly ExistingEntitySummary[];
  choices?: OneShotMaterialiseChoices | OneShotSaveChoices;
  source?: OneShotMaterialiseSource;
  loadMaterialiser?: MaterialiserModuleLoader;
}

export interface MaterialiseOneShotOptions {
  vault: AdventureMaterialiserVaultGateway;
  choices?: OneShotMaterialiseChoices | OneShotSaveChoices;
  source?: OneShotMaterialiseSource;
  deps?: OneShotMaterialiseDeps;
}
