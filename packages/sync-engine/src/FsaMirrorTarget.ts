export class MirrorPermissionError extends Error {
  constructor(message = "Local folder permission not granted") {
    super(message);
    this.name = "MirrorPermissionError";
  }
}

export class MirrorRootDisconnectedError extends Error {
  constructor(message = "Linked local folder is no longer accessible") {
    super(message);
    this.name = "MirrorRootDisconnectedError";
  }
}

export type MirrorTargetStat =
  | { exists: true; file: File; size: number; lastModified: number }
  | { exists: false };

export interface MirrorTargetFs {
  checkPermission(vaultId: string): Promise<PermissionState | "missing">;
  statFile(vaultId: string, filePath: string): Promise<MirrorTargetStat>;
  writeFile(
    vaultId: string,
    filePath: string,
    blob: Blob,
  ): Promise<{ size: number; lastModified: number }>;
  deleteFile(vaultId: string, filePath: string): Promise<void>;
}

function splitTargetPath(filePath: string): {
  dirParts: string[];
  fileName: string;
} {
  const parts = filePath
    .replace(/\\/g, "/")
    .split("/")
    .filter((p) => p.length > 0);
  if (parts.length === 0 || parts.some((p) => p === "." || p === "..")) {
    throw new Error(`Invalid mirror target path: "${filePath}"`);
  }
  const fileName = parts.pop()!;
  return { dirParts: parts, fileName };
}

function isErrorName(err: unknown, name: string): boolean {
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: string }).name === name
  );
}

type PermissionQueryFn = (descriptor?: {
  mode?: "read" | "readwrite";
}) => Promise<PermissionState>;

async function queryReadWritePermission(
  handle: FileSystemDirectoryHandle,
): Promise<PermissionState> {
  const queryFn = (handle as { queryPermission?: PermissionQueryFn })
    .queryPermission;
  if (typeof queryFn !== "function") return "prompt";
  return queryFn.call(handle, { mode: "readwrite" });
}

/**
 * File System Access API target adapter for single-path write-through mirroring.
 * Explicitly verifies readwrite permission and root directory accessibility so
 * revoked permissions or disconnected folders never masquerade as missing files.
 */
export class FsaMirrorTarget implements MirrorTargetFs {
  constructor(
    private readonly getLocalHandle: (
      vaultId: string,
    ) => Promise<FileSystemDirectoryHandle | null>,
  ) {}

  async checkPermission(vaultId: string): Promise<PermissionState | "missing"> {
    const root = await this.getLocalHandle(vaultId);
    if (!root) return "missing";
    try {
      return await queryReadWritePermission(root);
    } catch {
      return "missing";
    }
  }

  private async resolveTargetParent(
    vaultId: string,
    filePath: string,
    createDirs: boolean,
  ): Promise<{ dir: FileSystemDirectoryHandle; fileName: string }> {
    const root = await this.resolveAuthorizedRoot(vaultId);
    const { dirParts, fileName } = splitTargetPath(filePath);
    let current = root;
    for (const part of dirParts) {
      current = await current.getDirectoryHandle(part, { create: createDirs });
    }
    return { dir: current, fileName };
  }

  async statFile(vaultId: string, filePath: string): Promise<MirrorTargetStat> {
    try {
      const { dir, fileName } = await this.resolveTargetParent(
        vaultId,
        filePath,
        false,
      );
      const fileHandle = await dir.getFileHandle(fileName, {
        create: false,
      });
      const file = await fileHandle.getFile();
      return {
        exists: true,
        file,
        size: file.size,
        lastModified: file.lastModified,
      };
    } catch (err) {
      if (isErrorName(err, "NotFoundError")) {
        return { exists: false };
      }
      if (isErrorName(err, "NotAllowedError")) {
        throw new MirrorPermissionError();
      }
      throw err;
    }
  }

  async writeFile(
    vaultId: string,
    filePath: string,
    blob: Blob,
  ): Promise<{ size: number; lastModified: number }> {
    try {
      const { dir, fileName } = await this.resolveTargetParent(
        vaultId,
        filePath,
        true,
      );
      const fileHandle = await dir.getFileHandle(fileName, {
        create: true,
      });
      const writable = await fileHandle.createWritable({
        keepExistingData: false,
      });

      try {
        await writable.write(blob);
        await writable.close();
      } catch (writeErr) {
        try {
          await writable.abort();
        } catch {
          // Ignore abort cleanup error; rethrow original write failure
        }
        throw writeErr;
      }

      const writtenHandle = await dir.getFileHandle(fileName, {
        create: false,
      });
      const updated = await writtenHandle.getFile();
      return { size: updated.size, lastModified: updated.lastModified };
    } catch (err) {
      if (isErrorName(err, "NotAllowedError")) {
        throw new MirrorPermissionError();
      }
      throw err;
    }
  }

  async deleteFile(vaultId: string, filePath: string): Promise<void> {
    try {
      const { dir, fileName } = await this.resolveTargetParent(
        vaultId,
        filePath,
        false,
      );
      await dir.removeEntry(fileName);
    } catch (err) {
      if (isErrorName(err, "NotFoundError")) {
        return;
      }
      if (isErrorName(err, "NotAllowedError")) {
        throw new MirrorPermissionError();
      }
      throw err;
    }
  }

  private async resolveAuthorizedRoot(
    vaultId: string,
  ): Promise<FileSystemDirectoryHandle> {
    const root = await this.getLocalHandle(vaultId);
    if (!root) {
      throw new MirrorRootDisconnectedError();
    }

    let permission: PermissionState;
    try {
      permission = await queryReadWritePermission(root);
    } catch (err) {
      throw new MirrorRootDisconnectedError(
        err instanceof Error ? err.message : undefined,
      );
    }

    if (permission !== "granted") {
      throw new MirrorPermissionError();
    }

    try {
      for await (const _ of root as unknown as AsyncIterable<unknown>) {
        break;
      }
    } catch (err) {
      if (isErrorName(err, "NotAllowedError")) {
        throw new MirrorPermissionError();
      }
      throw new MirrorRootDisconnectedError(
        err instanceof Error ? err.message : undefined,
      );
    }

    return root;
  }
}
