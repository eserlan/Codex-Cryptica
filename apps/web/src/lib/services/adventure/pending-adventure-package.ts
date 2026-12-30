import { z } from "zod";
import {
  AdventureJsonV1Schema,
  MAX_ADVENTURE_JSON_BYTES,
  canonicalizeAdventureJson,
  type AdventureJsonV1,
  type SaveAdventureJsonResult,
  type StoredAdventurePackage,
} from "@codex/adventure-engine";
import {
  browserStorage,
  systemIdGenerator,
  type IdGenerator,
  type StorageLike,
} from "#lib/utils/runtime-deps.js";

export const PENDING_ADVENTURE_PACKAGE_KEY =
  "__codex_pending_adventure_package";

const HASH_RE = /^[a-f0-9]{64}$/;

const PendingAdventurePayloadSchema = z
  .object({
    version: z.literal(1),
    pkg: AdventureJsonV1Schema,
    sourceSlug: z.string().min(1).max(120).optional(),
    readyHash: z.string().regex(HASH_RE).optional(),
    readyVaultId: z.string().min(1).optional(),
    ownerToken: z.string().min(1).max(120).optional(),
    gmRevealed: z.boolean().optional(),
  })
  .refine((data) => Boolean(data.readyHash) === Boolean(data.readyVaultId), {
    message: "readyHash and readyVaultId must both be set together.",
    path: ["readyVaultId"],
  });

export type PendingAdventurePayload = z.infer<
  typeof PendingAdventurePayloadSchema
>;

export type StagePendingResult = { ok: true } | { ok: false; error: string };

export type ConsumePendingPackageResult =
  | { status: "empty" }
  | {
      status: "guest-blocked";
      pkg: AdventureJsonV1;
      sourceSlug?: string;
      ownerToken?: string;
      gmRevealed?: boolean;
    }
  | {
      status: "saved";
      package: AdventureJsonV1;
      hash: string;
      saveStatus: "created" | "deduplicated";
      readyOnly: boolean;
      acknowledge: () => void;
    }
  | {
      status: "error";
      pkg: AdventureJsonV1;
      error: string;
      ownerToken?: string;
    };

interface PeekSnapshot {
  payload: PendingAdventurePayload;
  raw: string;
}

/** Coordinates cross-route Adventure JSON v1 staging before saving to the owner Vault. */
export class PendingAdventurePackageService {
  constructor(
    private readonly storage: StorageLike = browserStorage,
    private readonly idGenerator: IdGenerator = systemIdGenerator,
  ) {}

  private writePayload(payload: PendingAdventurePayload): StagePendingResult {
    const serialized = JSON.stringify(payload);
    if (serialized.length > MAX_ADVENTURE_JSON_BYTES) {
      return {
        ok: false,
        error: "Compiled Adventure JSON exceeds local handoff size limit.",
      };
    }
    try {
      this.storage.setItem(PENDING_ADVENTURE_PACKAGE_KEY, serialized);
    } catch {
      return {
        ok: false,
        error:
          "Browser storage could not save this adventure for handoff. Download .v1.json instead.",
      };
    }
    if (this.storage.getItem(PENDING_ADVENTURE_PACKAGE_KEY) !== serialized) {
      return {
        ok: false,
        error:
          "Browser storage quota was reached while staging this adventure. Download .v1.json instead.",
      };
    }
    return { ok: true };
  }

  /** Stage an unsaved compiled Adventure JSON v1 package for Vault import on `/adventure`. */
  stage(
    pkg: AdventureJsonV1,
    sourceSlug?: string,
    ownerToken?: string,
    options?: { gmRevealed?: boolean },
  ): StagePendingResult {
    const parsed = AdventureJsonV1Schema.safeParse(pkg);
    if (!parsed.success) {
      return { ok: false, error: "Adventure JSON validation failed." };
    }
    return this.writePayload({
      version: 1,
      pkg: parsed.data,
      ownerToken: ownerToken ?? this.idGenerator.uuid(),
      ...(sourceSlug ? { sourceSlug } : {}),
      ...(options?.gmRevealed !== undefined
        ? { gmRevealed: options.gmRevealed }
        : {}),
    });
  }

  /**
   * Stage a package already persisted to Vault OPFS so `/adventure` verifies
   * and opens its start flow for that exact Vault.
   */
  stageReadyStart(
    pkg: AdventureJsonV1,
    hash: string,
    vaultId: string,
    sourceSlug?: string,
    ownerToken?: string,
    options?: { gmRevealed?: boolean },
  ): StagePendingResult {
    if (!HASH_RE.test(hash)) {
      return { ok: false, error: "Invalid saved adventure hash." };
    }
    if (!vaultId.trim()) {
      return { ok: false, error: "Invalid owner Vault identifier." };
    }
    const parsed = AdventureJsonV1Schema.safeParse(pkg);
    if (!parsed.success) {
      return { ok: false, error: "Adventure JSON validation failed." };
    }
    return this.writePayload({
      version: 1,
      pkg: parsed.data,
      readyHash: hash,
      readyVaultId: vaultId,
      ownerToken: ownerToken ?? this.idGenerator.uuid(),
      ...(sourceSlug ? { sourceSlug } : {}),
      ...(options?.gmRevealed !== undefined
        ? { gmRevealed: options.gmRevealed }
        : {}),
    });
  }

  private peekWithRaw(): PeekSnapshot | null {
    const raw = this.storage.getItem(PENDING_ADVENTURE_PACKAGE_KEY);
    if (!raw) return null;
    try {
      const parsed = PendingAdventurePayloadSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        this.clear();
        return null;
      }
      return { payload: parsed.data, raw };
    } catch {
      this.clear();
      return null;
    }
  }

  peek(): PendingAdventurePayload | null {
    return this.peekWithRaw()?.payload ?? null;
  }

  clear(): void {
    this.storage.removeItem(PENDING_ADVENTURE_PACKAGE_KEY);
  }

  /** Clear the staged payload only if its ownership token still matches. */
  clearIfOwned(ownerToken: string): boolean {
    const current = this.peek();
    if (!current || current.ownerToken !== ownerToken) return false;
    this.clear();
    return true;
  }

  private clearSnapshot(snapshot: PeekSnapshot): void {
    if (snapshot.payload.ownerToken) {
      this.clearIfOwned(snapshot.payload.ownerToken);
      return;
    }
    if (this.storage.getItem(PENDING_ADVENTURE_PACKAGE_KEY) === snapshot.raw) {
      this.clear();
    }
  }

  private buildErrorOutcome(
    staged: PendingAdventurePayload,
    error: string,
  ): ConsumePendingPackageResult {
    return {
      status: "error",
      pkg: staged.pkg,
      error,
      ...(staged.ownerToken ? { ownerToken: staged.ownerToken } : {}),
    };
  }

  private buildGuestBlockedOutcome(
    staged: PendingAdventurePayload,
  ): ConsumePendingPackageResult {
    return {
      status: "guest-blocked",
      pkg: staged.pkg,
      ...(staged.sourceSlug ? { sourceSlug: staged.sourceSlug } : {}),
      ...(staged.ownerToken ? { ownerToken: staged.ownerToken } : {}),
      ...(staged.gmRevealed !== undefined
        ? { gmRevealed: staged.gmRevealed }
        : {}),
    };
  }

  private async verifyAndConsumeReady(
    snapshot: PeekSnapshot,
    options: {
      vaultId: string;
      isGuest: boolean;
      loadStoredPackage: (
        vaultId: string,
        hash: string,
      ) => Promise<StoredAdventurePackage | null>;
    },
  ): Promise<ConsumePendingPackageResult> {
    const staged = snapshot.payload;
    if (staged.readyVaultId !== options.vaultId) {
      return { status: "empty" };
    }
    if (options.isGuest) {
      return this.buildGuestBlockedOutcome(staged);
    }
    try {
      const stored = await options.loadStoredPackage(
        options.vaultId,
        staged.readyHash!,
      );
      if (
        !stored ||
        stored.hash !== staged.readyHash ||
        canonicalizeAdventureJson(stored.package) !==
          canonicalizeAdventureJson(staged.pkg)
      ) {
        return this.buildErrorOutcome(
          staged,
          "Prepared adventure module was not found in this Vault or did not match. Export .v1.json instead.",
        );
      }
      return {
        status: "saved",
        package: stored.package,
        hash: stored.hash,
        saveStatus: "deduplicated",
        readyOnly: true,
        acknowledge: () => this.clearSnapshot(snapshot),
      };
    } catch (cause) {
      return this.buildErrorOutcome(
        staged,
        cause instanceof Error
          ? cause.message
          : "Could not verify the prepared adventure in this Vault.",
      );
    }
  }

  async consumeAndSaveToVault(options: {
    vaultId: string;
    isGuest: boolean;
    saveApprovedJson: (
      vaultId: string,
      pkg: AdventureJsonV1,
    ) => Promise<SaveAdventureJsonResult>;
    loadStoredPackage: (
      vaultId: string,
      hash: string,
    ) => Promise<StoredAdventurePackage | null>;
  }): Promise<ConsumePendingPackageResult> {
    const snapshot = this.peekWithRaw();
    if (!snapshot) return { status: "empty" };
    const staged = snapshot.payload;

    if (staged.readyHash) {
      return this.verifyAndConsumeReady(snapshot, options);
    }

    if (options.isGuest) {
      return this.buildGuestBlockedOutcome(staged);
    }

    try {
      const saved = await options.saveApprovedJson(options.vaultId, staged.pkg);
      return {
        status: "saved",
        package: saved.package,
        hash: saved.hash,
        saveStatus: saved.status,
        readyOnly: false,
        acknowledge: () => this.clearSnapshot(snapshot),
      };
    } catch (cause) {
      return {
        status: "error",
        pkg: staged.pkg,
        error:
          cause instanceof Error
            ? cause.message
            : "Could not save the prepared adventure to this Vault.",
        ...(staged.ownerToken ? { ownerToken: staged.ownerToken } : {}),
      };
    }
  }
}

export const pendingAdventurePackageService =
  new PendingAdventurePackageService();
