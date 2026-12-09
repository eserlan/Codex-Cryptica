import { type Clock } from "@codex/runtime";
import { hashBlob } from "./hash";
import { type MirrorTargetStat } from "./FsaMirrorTarget";
import {
  type EntryOutcome,
  type WriteThroughMirrorServiceDependencies,
  isMirrorExcludedPath,
  isProtectedDeletePath,
  normalizeMirrorPath,
  verifyDiskMatchesBaseline,
} from "./mirror-helpers";
import { type MirrorPendingEntry, type SyncEntry } from "./types";

/** Executes single-entry put/delete state transitions against baseline & disk. */
export class MirrorEntryProcessor {
  constructor(
    private readonly deps: Pick<
      WriteThroughMirrorServiceDependencies,
      "registry" | "opfsReader" | "targetFs"
    >,
    private readonly clock: Clock,
  ) {}

  async processEntry(row: MirrorPendingEntry): Promise<EntryOutcome> {
    const normalized = normalizeMirrorPath(row.filePath);
    if (
      !normalized ||
      (row.op === "delete" && isProtectedDeletePath(normalized)) ||
      isMirrorExcludedPath(normalized)
    ) {
      await this.clearIfVersion(row);
      return "skipped";
    }

    return row.op === "put"
      ? this.processPut(row, normalized)
      : this.processDelete(row, normalized);
  }

  async markRowErrorIfVersion(
    row: MirrorPendingEntry,
    message: string,
  ): Promise<void> {
    await this.updatePendingIfVersion(row, {
      status: "error",
      attempts: (row.attempts ?? 0) + 1,
      lastError: message,
      conflictReason: undefined,
    });
  }

  private async processPut(
    row: MirrorPendingEntry,
    filePath: string,
  ): Promise<EntryOutcome> {
    const opfsData = await this.deps.opfsReader.readFile(row.vaultId, filePath);
    if (!opfsData) {
      await this.clearIfVersion(row);
      return "skipped";
    }

    const opfsHash = await hashBlob(opfsData.blob);
    const [baseline, fsMeta] = await Promise.all([
      this.deps.registry.getEntry(row.vaultId, filePath),
      this.deps.targetFs.statFile(row.vaultId, filePath),
    ]);

    if (!baseline) {
      return this.processPutWithoutBaseline(
        row,
        filePath,
        opfsData.blob,
        opfsHash,
        fsMeta,
      );
    }

    if (!fsMeta.exists) {
      await this.markConflict(row, baseline, "external_delete");
      return "conflict";
    }

    const verification = await verifyDiskMatchesBaseline(baseline, fsMeta);
    if (verification.matched) {
      return this.writeAndRecord(
        row,
        filePath,
        opfsData.blob,
        opfsHash,
        baseline,
      );
    }

    const recovered = await this.tryRecoverPostWriteCrash(
      row,
      filePath,
      opfsData.blob,
      opfsHash,
      baseline,
      fsMeta,
      verification.fsHash,
    );
    if (recovered) return "skipped";

    await this.markConflict(row, baseline, "external_edit");
    return "conflict";
  }

  private async tryRecoverPostWriteCrash(
    row: MirrorPendingEntry,
    filePath: string,
    opfsBlob: Blob,
    opfsHash: string,
    baseline: SyncEntry,
    fsMeta: Extract<MirrorTargetStat, { exists: true }>,
    knownFsHash: string | undefined,
  ): Promise<boolean> {
    if (baseline.status !== "SYNCED" || fsMeta.size !== opfsBlob.size) {
      return false;
    }
    const fsHash = knownFsHash ?? (await hashBlob(fsMeta.file));
    if (fsHash !== opfsHash) return false;

    await this.deps.registry.putEntry({
      ...baseline,
      lastSyncedFsModified: fsMeta.lastModified,
      lastSyncedFsSize: fsMeta.size,
      lastSyncedOpfsHash: opfsHash,
      status: "SYNCED",
    });
    await this.clearIfVersion(row, filePath);
    return true;
  }

  private async processPutWithoutBaseline(
    row: MirrorPendingEntry,
    filePath: string,
    opfsBlob: Blob,
    opfsHash: string,
    fsMeta: MirrorTargetStat,
  ): Promise<EntryOutcome> {
    if (!fsMeta.exists) {
      return this.writeAndRecord(row, filePath, opfsBlob, opfsHash, undefined);
    }

    if (
      fsMeta.size === opfsBlob.size &&
      (await hashBlob(fsMeta.file)) === opfsHash
    ) {
      await this.deps.registry.putEntry({
        vaultId: row.vaultId,
        filePath,
        lastSyncedFsModified: fsMeta.lastModified,
        lastSyncedFsSize: fsMeta.size,
        lastSyncedOpfsHash: opfsHash,
        status: "SYNCED",
      });
      await this.clearIfVersion(row);
      return "skipped";
    }

    await this.markConflict(row, undefined, "external_create");
    return "conflict";
  }

  private async processDelete(
    row: MirrorPendingEntry,
    filePath: string,
  ): Promise<EntryOutcome> {
    const [baseline, fsMeta] = await Promise.all([
      this.deps.registry.getEntry(row.vaultId, filePath),
      this.deps.targetFs.statFile(row.vaultId, filePath),
    ]);

    if (!fsMeta.exists) {
      if (baseline) {
        await this.deps.registry.deleteEntry(row.vaultId, filePath);
      }
      await this.clearIfVersion(row);
      return "skipped";
    }

    if (!baseline) {
      await this.markConflict(row, undefined, "external_create");
      return "conflict";
    }

    const verification = await verifyDiskMatchesBaseline(baseline, fsMeta);
    if (!verification.matched) {
      await this.markConflict(row, baseline, "external_edit");
      return "conflict";
    }

    await this.deps.targetFs.deleteFile(row.vaultId, filePath);
    await this.deps.registry.deleteEntry(row.vaultId, filePath);
    await this.clearIfVersion(row);
    return "deleted";
  }

  private async writeAndRecord(
    row: MirrorPendingEntry,
    filePath: string,
    opfsBlob: Blob,
    opfsHash: string,
    existingBaseline: SyncEntry | undefined,
  ): Promise<EntryOutcome> {
    const written = await this.deps.targetFs.writeFile(
      row.vaultId,
      filePath,
      opfsBlob,
    );
    await this.deps.registry.putEntry({
      ...existingBaseline,
      vaultId: row.vaultId,
      filePath,
      lastSyncedFsModified: written.lastModified,
      lastSyncedFsSize: written.size,
      lastSyncedOpfsHash: opfsHash,
      status: "SYNCED",
    });
    await this.clearIfVersion(row);
    return "written";
  }

  private async clearIfVersion(
    row: MirrorPendingEntry,
    filePath: string = row.filePath,
  ): Promise<void> {
    await this.deps.registry.deleteMirrorPendingIfVersion(
      row.vaultId,
      filePath,
      row.version,
    );
  }

  private async updatePendingIfVersion(
    row: MirrorPendingEntry,
    patch: Partial<MirrorPendingEntry>,
  ): Promise<void> {
    const latest = await this.deps.registry.getMirrorPending(
      row.vaultId,
      row.filePath,
    );
    if (latest && latest.version !== row.version) {
      return;
    }
    await this.deps.registry.putMirrorPending({
      ...row,
      ...patch,
      updatedAt: this.clock.now(),
    });
  }

  private async markConflict(
    row: MirrorPendingEntry,
    baseline: SyncEntry | undefined,
    reason: NonNullable<MirrorPendingEntry["conflictReason"]>,
  ): Promise<void> {
    if (baseline) {
      await this.deps.registry.putEntry({
        ...baseline,
        status: "CONFLICT",
      });
    }
    await this.updatePendingIfVersion(row, {
      status: "conflict",
      conflictReason: reason,
      lastError: undefined,
    });
  }
}
