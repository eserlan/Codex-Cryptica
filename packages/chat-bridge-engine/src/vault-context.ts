import {
  parseVaultAvailabilityProbeRequest,
  VAULT_NOT_AUTHORISED_ERROR_CODE,
  VAULT_NOT_AUTHORISED_MESSAGE,
  type GetActiveVaultResponse,
  type ListVaultsResponse,
  type SwitchVaultErrorResponse,
  type SwitchVaultResponse,
  type VaultAvailability,
  type VaultAvailabilityProbeEntry,
  type VaultGrantScope,
  type VaultSelectionState,
  type VaultSummaryItem,
} from "schema";
import type {
  VaultAccessProvider,
  VaultAccessStatus,
  VaultAvailabilityState,
} from "./scope";
import type { NoteSource } from "./types";

export interface SessionVaultSelection {
  readonly selectedVaultId: string | null;
  readonly selectionVersion: number;
}

export interface AuthorisedVaultGrant {
  readonly grantId: string;
  readonly vaultId: string;
  readonly scope: VaultGrantScope;
  readonly expiresAt: number;
  readonly revokedAt?: number;
}

export interface VaultSelectionStore {
  get(): Promise<SessionVaultSelection> | SessionVaultSelection;
  set(next: SessionVaultSelection): Promise<void> | void;
}

export type AvailabilitySource =
  | ReadonlyMap<string, VaultAccessStatus>
  | Pick<VaultAccessProvider, "getAvailability">;

const DEFAULT_UNAVAILABLE_REASON = "inactive_vault_access_disabled";

export function normalizeVaultAvailability(
  state: VaultAvailabilityState,
): VaultAvailability {
  if (state === "deleted") return "unavailable";
  return state;
}

export function toSelectionState(
  availability: VaultAvailability,
): VaultSelectionState {
  if (availability === "ready") return "ready";
  if (availability === "paused") return "paused";
  return "unavailable";
}

/**
 * Default pre-#6703 `VaultAccessProvider` stub: reports `"ready"` only when
 * `vaultId` is the currently open UI vault, otherwise `"unavailable"` with
 * `reason: "inactive_vault_access_disabled"`.
 */
export function createActiveOnlyVaultAccessProvider(
  source: Pick<NoteSource, "activeVaultId">,
  getDisplayName?: (vaultId: string) => string | null,
): VaultAccessProvider {
  return {
    async getAvailability(vaultId: string): Promise<VaultAccessStatus> {
      const displayName = getDisplayName?.(vaultId) ?? null;
      if (source.activeVaultId() === vaultId) {
        return {
          vaultId,
          displayName,
          availability: "ready",
        };
      }
      return {
        vaultId,
        displayName,
        availability: "unavailable",
        reason: DEFAULT_UNAVAILABLE_REASON,
      };
    },
    async openScopedSource() {
      return null;
    },
  };
}

export function filterActiveGrants(
  grants: readonly AuthorisedVaultGrant[],
  now = Date.now(),
): AuthorisedVaultGrant[] {
  return grants.filter(
    (grant) => grant.revokedAt === undefined && grant.expiresAt > now,
  );
}

/**
 * Clears `selectedVaultId` to `null` (incrementing `selectionVersion`) when the
 * currently selected vault is no longer in active, unexpired grants. Never
 * falls back silently to another granted or open vault.
 */
export function reconcileSelectionWithGrants(
  selection: SessionVaultSelection,
  grants: readonly AuthorisedVaultGrant[],
  now = Date.now(),
): { selection: SessionVaultSelection; changed: boolean } {
  const active = filterActiveGrants(grants, now);
  if (selection.selectedVaultId === null) {
    return { selection, changed: false };
  }
  const stillActive = active.some(
    (grant) => grant.vaultId === selection.selectedVaultId,
  );
  if (stillActive) {
    return { selection, changed: false };
  }
  return {
    selection: {
      selectedVaultId: null,
      selectionVersion: selection.selectionVersion + 1,
    },
    changed: true,
  };
}

export function resolveEffectiveActiveGrant(
  selection: SessionVaultSelection,
  activeGrants: readonly AuthorisedVaultGrant[],
  legacySingleVaultCompat = true,
): { grant: AuthorisedVaultGrant | null; implicit: boolean } {
  if (selection.selectedVaultId !== null) {
    const match =
      activeGrants.find((g) => g.vaultId === selection.selectedVaultId) ?? null;
    return { grant: match, implicit: false };
  }
  if (
    legacySingleVaultCompat &&
    selection.selectionVersion === 0 &&
    activeGrants.length === 1
  ) {
    return { grant: activeGrants[0], implicit: true };
  }
  return { grant: null, implicit: false };
}

async function queryAvailabilityStatus(
  vaultId: string,
  availabilitySource?: AvailabilitySource,
): Promise<VaultAccessStatus> {
  if (!availabilitySource) {
    return {
      vaultId,
      displayName: null,
      availability: "unavailable",
      reason: DEFAULT_UNAVAILABLE_REASON,
    };
  }
  if (availabilitySource instanceof Map) {
    return (
      availabilitySource.get(vaultId) ?? {
        vaultId,
        displayName: null,
        availability: "unavailable",
        reason: DEFAULT_UNAVAILABLE_REASON,
      }
    );
  }
  if (
    typeof (availabilitySource as ReadonlyMap<string, VaultAccessStatus>)
      .get === "function"
  ) {
    return (
      (availabilitySource as ReadonlyMap<string, VaultAccessStatus>).get(
        vaultId,
      ) ?? {
        vaultId,
        displayName: null,
        availability: "unavailable",
        reason: DEFAULT_UNAVAILABLE_REASON,
      }
    );
  }
  try {
    return await (
      availabilitySource as Pick<VaultAccessProvider, "getAvailability">
    ).getAvailability(vaultId);
  } catch {
    return {
      vaultId,
      displayName: null,
      availability: "unavailable",
      reason: "availability_check_failed",
    };
  }
}

export async function resolveAuthorisedVaultAvailability(
  vaultIds: readonly string[],
  provider: Pick<VaultAccessProvider, "getAvailability">,
): Promise<Map<string, VaultAccessStatus>> {
  const uniqueIds = [...new Set(vaultIds)];
  const entries = await Promise.all(
    uniqueIds.map(async (vaultId) => {
      const status = await queryAvailabilityStatus(vaultId, provider);
      return [vaultId, status] as const;
    }),
  );
  return new Map(entries);
}

/**
 * Device-side handler for `vault_availability` probes. Intersects requested IDs
 * with `authorisedVaultIds` so ungranted vault metadata is never returned.
 */
export async function answerVaultAvailabilityProbe(
  rawValue: string,
  authorisedVaultIds: ReadonlySet<string>,
  provider: Pick<VaultAccessProvider, "getAvailability">,
): Promise<string | null> {
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(rawValue);
  } catch {
    return null;
  }
  const req = parseVaultAvailabilityProbeRequest(parsedJson);
  if (!req) return null;

  const allowedIds = req.vaultIds.filter((id) => authorisedVaultIds.has(id));
  const statusMap = await resolveAuthorisedVaultAvailability(
    allowedIds,
    provider,
  );
  const statuses: VaultAvailabilityProbeEntry[] = allowedIds.map((vaultId) => {
    const status = statusMap.get(vaultId);
    const availability = status
      ? normalizeVaultAvailability(status.availability)
      : "unavailable";
    const reason = status?.reason ?? undefined;
    return {
      vaultId,
      displayName: status?.displayName ?? null,
      availability,
      ...(reason ? { reason } : {}),
    };
  });
  return JSON.stringify({ statuses });
}

export interface ListVaultsOptions {
  readonly grants: readonly AuthorisedVaultGrant[];
  readonly selection: SessionVaultSelection;
  readonly availability?: AvailabilitySource;
  readonly legacySingleVaultCompat?: boolean;
  readonly now?: number;
}

export async function handleListVaults(
  options: ListVaultsOptions,
): Promise<ListVaultsResponse> {
  const now = options.now ?? Date.now();
  const activeGrants = filterActiveGrants(options.grants, now);
  const { selection } = reconcileSelectionWithGrants(
    options.selection,
    activeGrants,
    now,
  );
  const { grant: activeGrant } = resolveEffectiveActiveGrant(
    selection,
    activeGrants,
    options.legacySingleVaultCompat ?? true,
  );

  const items: VaultSummaryItem[] = await Promise.all(
    activeGrants.map(async (grant) => {
      const status = await queryAvailabilityStatus(
        grant.vaultId,
        options.availability,
      );
      const availability = normalizeVaultAvailability(status.availability);
      const reason =
        availability !== "ready"
          ? (status.reason ??
            (status.availability === "deleted"
              ? "vault_deleted"
              : DEFAULT_UNAVAILABLE_REASON))
          : status.reason;
      const displayName =
        typeof status.displayName === "string" &&
        status.displayName.trim().length > 0
          ? status.displayName.trim()
          : grant.vaultId;
      return {
        vaultId: grant.vaultId,
        displayName,
        scope: grant.scope,
        availability,
        ...(reason ? { reason } : {}),
        active: activeGrant?.vaultId === grant.vaultId,
        expiresAt: grant.expiresAt,
      };
    }),
  );

  const activeVaultId = activeGrant?.vaultId ?? null;
  const activeItem = activeVaultId
    ? items.find((item) => item.vaultId === activeVaultId)
    : undefined;
  const selectionState: VaultSelectionState = activeItem
    ? toSelectionState(activeItem.availability)
    : "no_selection";

  return {
    vaults: items,
    activeVaultId,
    selectionState,
  };
}

export interface GetActiveVaultOptions {
  readonly grants: readonly AuthorisedVaultGrant[];
  readonly selection: SessionVaultSelection;
  readonly availability?: AvailabilitySource;
  readonly legacySingleVaultCompat?: boolean;
  readonly now?: number;
}

export async function handleGetActiveVault(
  options: GetActiveVaultOptions,
): Promise<GetActiveVaultResponse> {
  const now = options.now ?? Date.now();
  const activeGrants = filterActiveGrants(options.grants, now);
  const { selection } = reconcileSelectionWithGrants(
    options.selection,
    activeGrants,
    now,
  );
  const { grant: activeGrant } = resolveEffectiveActiveGrant(
    selection,
    activeGrants,
    options.legacySingleVaultCompat ?? true,
  );

  if (!activeGrant) {
    return {
      selected: false,
      vaultId: null,
      displayName: null,
      scope: null,
      state: "no_selection",
      reason:
        activeGrants.length === 0
          ? "No authorised vaults on this connection."
          : "No vault selected; call list_vaults then switch_vault.",
    };
  }

  const status = await queryAvailabilityStatus(
    activeGrant.vaultId,
    options.availability,
  );
  const availability = normalizeVaultAvailability(status.availability);
  const state = toSelectionState(availability);
  const reason =
    availability !== "ready"
      ? (status.reason ?? DEFAULT_UNAVAILABLE_REASON)
      : status.reason;

  return {
    selected: true,
    vaultId: activeGrant.vaultId,
    displayName: status.displayName ?? null,
    scope: activeGrant.scope,
    state,
    ...(reason ? { reason } : {}),
  };
}

export interface SwitchVaultOptions {
  readonly vaultId: string;
  readonly grants: readonly AuthorisedVaultGrant[];
  readonly selectionStore: VaultSelectionStore;
  readonly availability?: AvailabilitySource;
  readonly now?: number;
}

export type SwitchVaultOutcome =
  | {
      ok: true;
      response: SwitchVaultResponse;
      selection: SessionVaultSelection;
    }
  | { ok: false; error: SwitchVaultErrorResponse };

export function makeVaultNotAuthorisedError(): SwitchVaultErrorResponse {
  return {
    isError: true,
    status: "unavailable",
    errorCode: VAULT_NOT_AUTHORISED_ERROR_CODE,
    message: VAULT_NOT_AUTHORISED_MESSAGE,
  };
}

export async function handleSwitchVault(
  options: SwitchVaultOptions,
): Promise<SwitchVaultOutcome> {
  const now = options.now ?? Date.now();
  const activeGrants = filterActiveGrants(options.grants, now);
  const targetGrant = activeGrants.find(
    (grant) => grant.vaultId === options.vaultId,
  );

  if (!targetGrant) {
    return {
      ok: false,
      error: makeVaultNotAuthorisedError(),
    };
  }

  const prev = await options.selectionStore.get();
  const next: SessionVaultSelection = {
    selectedVaultId: targetGrant.vaultId,
    selectionVersion: prev.selectionVersion + 1,
  };
  await options.selectionStore.set(next);

  const status = await queryAvailabilityStatus(
    targetGrant.vaultId,
    options.availability,
  );
  const availability = normalizeVaultAvailability(status.availability);
  const reason =
    availability !== "ready"
      ? (status.reason ?? DEFAULT_UNAVAILABLE_REASON)
      : status.reason;

  return {
    ok: true,
    selection: next,
    response: {
      switched: true,
      vaultId: targetGrant.vaultId,
      displayName: status.displayName ?? null,
      scope: targetGrant.scope,
      availability,
      selectionVersion: next.selectionVersion,
      ...(reason ? { reason } : {}),
    },
  };
}

export function serializeSelectionState(
  selection: SessionVaultSelection,
): string {
  return JSON.stringify({
    selectedVaultId: selection.selectedVaultId,
    selectionVersion: selection.selectionVersion,
  });
}

export function parseSelectionState(
  raw: unknown,
): SessionVaultSelection | null {
  let parsed: unknown = raw;
  if (typeof raw === "string") {
    try {
      parsed = JSON.parse(raw);
    } catch {
      return null;
    }
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return null;
  }
  const record = parsed as Record<string, unknown>;
  const { selectedVaultId, selectionVersion } = record;
  if (
    selectedVaultId !== null &&
    (typeof selectedVaultId !== "string" || selectedVaultId.trim().length === 0)
  ) {
    return null;
  }
  if (
    typeof selectionVersion !== "number" ||
    !Number.isSafeInteger(selectionVersion) ||
    selectionVersion < 0
  ) {
    return null;
  }
  return { selectedVaultId, selectionVersion };
}

/**
 * Coordinates atomic, serialized session-scoped vault selection updates with
 * reconnect persistence and automatic revocation/expiry clearing.
 */
export class SessionVaultContextManager {
  private selection: SessionVaultSelection;
  private queue: Promise<void> = Promise.resolve();

  constructor(
    initialSelection: SessionVaultSelection = {
      selectedVaultId: null,
      selectionVersion: 0,
    },
  ) {
    this.selection = { ...initialSelection };
  }

  private runSerialized<T>(task: () => Promise<T>): Promise<T> {
    const next = this.queue.then(task, task);
    this.queue = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }

  get currentSelection(): SessionVaultSelection {
    return this.selection;
  }

  serialize(): string {
    return serializeSelectionState(this.selection);
  }

  restore(raw: unknown): SessionVaultSelection {
    const parsed = parseSelectionState(raw);
    if (parsed) {
      this.selection = parsed;
    }
    return this.selection;
  }

  // fallow-ignore-next-line unused-class-member
  async reconcileGrants(
    grants: readonly AuthorisedVaultGrant[],
    now = Date.now(),
  ): Promise<{ selection: SessionVaultSelection; changed: boolean }> {
    return this.runSerialized(async () => {
      const result = reconcileSelectionWithGrants(this.selection, grants, now);
      if (result.changed) {
        this.selection = result.selection;
      }
      return result;
    });
  }

  async listVaults(options: {
    grants: readonly AuthorisedVaultGrant[];
    availability?: AvailabilitySource;
    legacySingleVaultCompat?: boolean;
    now?: number;
  }): Promise<ListVaultsResponse> {
    return this.runSerialized(async () => {
      const now = options.now ?? Date.now();
      const reconciled = reconcileSelectionWithGrants(
        this.selection,
        options.grants,
        now,
      );
      if (reconciled.changed) this.selection = reconciled.selection;
      return handleListVaults({
        grants: options.grants,
        selection: this.selection,
        availability: options.availability,
        legacySingleVaultCompat: options.legacySingleVaultCompat,
        now,
      });
    });
  }

  async getActiveVault(options: {
    grants: readonly AuthorisedVaultGrant[];
    availability?: AvailabilitySource;
    legacySingleVaultCompat?: boolean;
    now?: number;
  }): Promise<GetActiveVaultResponse> {
    return this.runSerialized(async () => {
      const now = options.now ?? Date.now();
      const reconciled = reconcileSelectionWithGrants(
        this.selection,
        options.grants,
        now,
      );
      if (reconciled.changed) this.selection = reconciled.selection;
      return handleGetActiveVault({
        grants: options.grants,
        selection: this.selection,
        availability: options.availability,
        legacySingleVaultCompat: options.legacySingleVaultCompat,
        now,
      });
    });
  }

  async switchVault(options: {
    vaultId: string;
    grants: readonly AuthorisedVaultGrant[];
    availability?: AvailabilitySource;
    now?: number;
  }): Promise<SwitchVaultOutcome> {
    return this.runSerialized(() =>
      handleSwitchVault({
        vaultId: options.vaultId,
        grants: options.grants,
        availability: options.availability,
        now: options.now,
        selectionStore: {
          get: () => this.selection,
          set: (next) => {
            this.selection = next;
          },
        },
      }),
    );
  }
}
