/** Payloads, outcomes and instrumentation shared by cloud backup operations. */
import type { CloudBackupTrashEviction } from "schema";

export interface VaultBundlePayload {
  vaultTitle: string;
  bundle: unknown;
  /**
   * Media as raw bytes. Uploaded one request each rather than inlined here, so
   * neither end has to hold a whole vault in memory (and so base64 does not
   * add a third to every byte on the wire).
   */
  assets?: { assetId: string; bytes: Uint8Array; mimeType: string }[];
  /** Files the backup already holds that this device cannot read; never pruned. */
  keepAssetIds?: string[];
}

/** Files sent so far out of those that need sending; unchanged ones are not counted. */
export interface UploadProgress {
  uploaded: number;
  total: number;
}

/**
 * Privacy-safe stage timing: counts, bytes and milliseconds only, never
 * content. Shared vocabulary so the app can attribute a save across layers —
 * `hydrate`/`build` are measured where the snapshot is assembled, `hash`
 * where unchanged media is detected, `serialize`/`upload` where it leaves.
 * Exists to answer "is the main thread the bottleneck" with numbers.
 */
export type CloudBackupTimingStage =
  | "hydrate"
  | "build"
  | "hash"
  | "serialize"
  | "upload";

export interface CloudBackupTiming {
  stage: CloudBackupTimingStage;
  durationMs: number;
  /** Items processed (entities hydrated, assets hashed, files uploaded). */
  count?: number;
  /** Bytes processed (asset bytes read, commit body length). */
  bytes?: number;
}

export type CloudBackupOutcome<T> =
  | { ok: true; value: T; trashEvicted?: CloudBackupTrashEviction }
  | {
      ok: false;
      error: string;
      status?: number;
      /** The worker's error code, when it sent one (for example `device_limit`). */
      code?: string;
      /**
       * Set on the conflict path (#3189): the remote changed since our last
       * push, so nothing was uploaded. The caller must preserve local data
       * and surface the conflict instead of retrying blindly.
       */
      conflict?: boolean;
      /**
       * An editor got 404: the group link was replaced, sharing was turned
       * off or the backup is gone. Never a reason to try a full upload.
       */
      linkGone?: true;
      remoteLastPushedAt?: string | null;
    };

export interface SnapshotUploadOptions {
  /**
   * Asset ids whose bytes the server already holds (#3189 autosync): their
   * PUT is skipped but they are still listed in the commit, so nothing is
   * pruned. Skipped assets are left out of the progress count.
   */
  skipAssetUploadIds?: ReadonlySet<string> | readonly string[];
  /** Cancels remaining uploads and prevents an aborted push from rewriting local status. */
  signal?: AbortSignal;
  /** Stage timings for the worker-or-not question; same pattern as `onProgress`. */
  onTiming?: (timing: CloudBackupTiming) => void;
}
