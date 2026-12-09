import type { ISyncIOAdapter } from "./sync-coordinator";

export interface ConflictSquashResult {
  deleted: number;
  promoted: number;
}

type ConflictIO = Pick<
  ISyncIOAdapter,
  "walkDirectory" | "writeOpfsFile" | "deleteOpfsEntry"
>;

interface ConflictGroup {
  originalPath: string[];
  variants: Array<{
    path: string[];
    handle: FileSystemFileHandle;
    lastModified: number;
    isConflict: boolean;
  }>;
}

async function collectConflictGroups(
  ioAdapter: ConflictIO,
  root: FileSystemDirectoryHandle,
): Promise<Map<string, ConflictGroup>> {
  const allFiles = await ioAdapter.walkDirectory(root);
  const groups = new Map<string, ConflictGroup>();

  for (const file of allFiles) {
    const filename = file.path[file.path.length - 1];
    const conflictIndex = filename.indexOf(".conflict-");
    const extIndex = filename.lastIndexOf(".");
    const logicalName =
      conflictIndex !== -1
        ? filename.substring(0, conflictIndex) +
          (extIndex !== -1 ? filename.substring(extIndex) : "")
        : filename;

    const originalPath = [...file.path.slice(0, -1), logicalName];
    const logicalPath = originalPath.join("/");
    let group = groups.get(logicalPath);
    if (!group) {
      group = { originalPath, variants: [] };
      groups.set(logicalPath, group);
    }

    const f = await file.handle.getFile();
    group.variants.push({
      ...file,
      lastModified: f.lastModified,
      isConflict: conflictIndex !== -1,
    });
  }

  return groups;
}

async function promoteVariant(
  ioAdapter: ConflictIO,
  root: FileSystemDirectoryHandle,
  targetVaultId: string | undefined,
  originalPath: string[],
  variant: ConflictGroup["variants"][number],
): Promise<boolean> {
  try {
    const blob = await variant.handle.getFile();
    await ioAdapter.writeOpfsFile(originalPath, blob, root, targetVaultId);
    await ioAdapter.deleteOpfsEntry(root, variant.path, targetVaultId);
    return true;
  } catch (err) {
    console.error(`Failed to promote ${variant.path.join("/")}`, err);
    return false;
  }
}

async function resolveConflictGroup(
  ioAdapter: ConflictIO,
  root: FileSystemDirectoryHandle,
  targetVaultId: string | undefined,
  group: ConflictGroup,
): Promise<ConflictSquashResult> {
  if (group.variants.length === 1) {
    const only = group.variants[0];
    if (!only.isConflict) return { deleted: 0, promoted: 0 };
    const promoted = await promoteVariant(
      ioAdapter,
      root,
      targetVaultId,
      group.originalPath,
      only,
    );
    return { deleted: 0, promoted: promoted ? 1 : 0 };
  }

  group.variants.sort((a, b) => b.lastModified - a.lastModified);
  const [winner, ...losers] = group.variants;
  let deleted = 0;
  for (const loser of losers) {
    await ioAdapter.deleteOpfsEntry(root, loser.path, targetVaultId);
    deleted++;
  }

  const promoted = winner.isConflict
    ? await promoteVariant(
        ioAdapter,
        root,
        targetVaultId,
        group.originalPath,
        winner,
      )
    : false;
  return { deleted, promoted: promoted ? 1 : 0 };
}

/**
 * Squashes `.conflict-*` variants within a single root handle, promoting the
 * newest version to the canonical path and deleting older variants.
 * Passes `targetVaultId` only when operating on the OPFS vault root so local
 * folder cleanup never emits spurious OPFS mutation events or hashes.
 */
export async function squashConflictDirectory(
  ioAdapter: ConflictIO,
  root: FileSystemDirectoryHandle,
  targetVaultId: string | undefined,
): Promise<ConflictSquashResult> {
  const groups = await collectConflictGroups(ioAdapter, root);
  let deleted = 0;
  let promoted = 0;

  for (const group of groups.values()) {
    const res = await resolveConflictGroup(
      ioAdapter,
      root,
      targetVaultId,
      group,
    );
    deleted += res.deleted;
    promoted += res.promoted;
  }

  return { deleted, promoted };
}
