import { z } from "zod";
import {
  AdventureJsonV1Schema,
  MAX_ADVENTURE_JSON_BYTES,
  type AdventureJsonV1,
  type SaveAdventureJsonResult,
} from "@codex/adventure-engine";
import { browserStorage, type StorageLike } from "#lib/utils/runtime-deps.js";

export const PENDING_ADVENTURE_PACKAGE_KEY =
  "__codex_pending_adventure_package";

const HASH_RE = /^[a-f0-9]{64}$/;

const PendingAdventurePayloadSchema = z.object({
  version: z.literal(1),
  pkg: AdventureJsonV1Schema,
  sourceSlug: z.string().min(1).max(120).optional(),
  readyHash: z.string().regex(HASH_RE).optional(),
});

export type PendingAdventurePayload = z.infer<
  typeof PendingAdventurePayloadSchema
>;

export type StagePendingResult = { ok: true } | { ok: false; error: string };

export type ConsumePendingPackageResult =
  | { status: "empty" }
  | { status: "guest-blocked"; pkg: AdventureJsonV1; sourceSlug?: string }
  | {
      status: "saved";
      package: AdventureJsonV1;
      hash: string;
      saveStatus: "created" | "deduplicated";
      readyOnly: boolean;
    }
  | { status: "error"; pkg: AdventureJsonV1; error: string };

/** Coordinates cross-route Adventure JSON v1 staging before saving to the owner Vault. */
export class PendingAdventurePackageService {
  constructor(private readonly storage: StorageLike = browserStorage) {}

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
  stage(pkg: AdventureJsonV1, sourceSlug?: string): StagePendingResult {
    const parsed = AdventureJsonV1Schema.safeParse(pkg);
    if (!parsed.success) {
      return { ok: false, error: "Adventure JSON validation failed." };
    }
    return this.writePayload({
      version: 1,
      pkg: parsed.data,
      ...(sourceSlug ? { sourceSlug } : {}),
    });
  }

  /** Stage a package already persisted to Vault OPFS so `/adventure` opens its start flow. */
  stageReadyStart(
    pkg: AdventureJsonV1,
    hash: string,
    sourceSlug?: string,
  ): StagePendingResult {
    if (!HASH_RE.test(hash)) {
      return { ok: false, error: "Invalid saved adventure hash." };
    }
    const parsed = AdventureJsonV1Schema.safeParse(pkg);
    if (!parsed.success) {
      return { ok: false, error: "Adventure JSON validation failed." };
    }
    return this.writePayload({
      version: 1,
      pkg: parsed.data,
      readyHash: hash,
      ...(sourceSlug ? { sourceSlug } : {}),
    });
  }

  peek(): PendingAdventurePayload | null {
    const raw = this.storage.getItem(PENDING_ADVENTURE_PACKAGE_KEY);
    if (!raw) return null;
    try {
      const parsed = PendingAdventurePayloadSchema.safeParse(JSON.parse(raw));
      if (!parsed.success) {
        this.clear();
        return null;
      }
      return parsed.data;
    } catch {
      this.clear();
      return null;
    }
  }

  clear(): void {
    this.storage.removeItem(PENDING_ADVENTURE_PACKAGE_KEY);
  }

  async consumeAndSaveToVault(options: {
    vaultId: string;
    isGuest: boolean;
    saveApprovedJson: (
      vaultId: string,
      pkg: AdventureJsonV1,
    ) => Promise<SaveAdventureJsonResult>;
  }): Promise<ConsumePendingPackageResult> {
    const staged = this.peek();
    if (!staged) return { status: "empty" };

    if (options.isGuest) {
      return {
        status: "guest-blocked",
        pkg: staged.pkg,
        ...(staged.sourceSlug ? { sourceSlug: staged.sourceSlug } : {}),
      };
    }

    if (staged.readyHash) {
      this.clear();
      return {
        status: "saved",
        package: staged.pkg,
        hash: staged.readyHash,
        saveStatus: "deduplicated",
        readyOnly: true,
      };
    }

    try {
      const saved = await options.saveApprovedJson(options.vaultId, staged.pkg);
      this.clear();
      return {
        status: "saved",
        package: saved.package,
        hash: saved.hash,
        saveStatus: saved.status,
        readyOnly: false,
      };
    } catch (cause) {
      return {
        status: "error",
        pkg: staged.pkg,
        error:
          cause instanceof Error
            ? cause.message
            : "Could not save the prepared adventure to this Vault.",
      };
    }
  }
}

export const pendingAdventurePackageService =
  new PendingAdventurePackageService();
