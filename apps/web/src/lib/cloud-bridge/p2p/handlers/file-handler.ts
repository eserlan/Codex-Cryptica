import { BaseHandler, type P2PHandlerContext } from "./base-handler";
import type { P2PMessage } from "../p2p-protocol";
import type { P2PConnection } from "../transport/transport-interface";
import { debugStore } from "../../../stores/debug.svelte";
import { resolveAllowedGuestFilePaths } from "./file-access-policy";

const CHUNK_SIZE = 16 * 1024;

const MIME_BY_EXTENSION: Record<string, string> = {
  ".webp": "image/webp",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".wav": "audio/wav",
  ".mp3": "audio/mpeg",
  ".ogg": "audio/ogg",
};

async function openVaultFile(
  vaultHandle: FileSystemDirectoryHandle,
  relativePath: string,
): Promise<FileSystemFileHandle> {
  const parts = relativePath.split("/");
  let currentDir = vaultHandle;
  for (let i = 0; i < parts.length - 1; i++) {
    currentDir = await currentDir.getDirectoryHandle(parts[i]);
  }
  return currentDir.getFileHandle(parts[parts.length - 1]);
}

function inferMimeType(file: File, resolvedPath: string): string {
  if (file.type) return file.type;
  const name = (file.name || resolvedPath).toLowerCase();
  const dotIndex = name.lastIndexOf(".");
  const ext = dotIndex >= 0 ? name.slice(dotIndex) : "";
  return MIME_BY_EXTENSION[ext] ?? "application/octet-stream";
}

async function resolveFirstAllowlistedFile(
  vaultHandle: FileSystemDirectoryHandle,
  candidatePaths: string[],
): Promise<{ fileHandle: FileSystemFileHandle; resolvedPath: string } | null> {
  for (const candidatePath of candidatePaths) {
    try {
      const fileHandle = await openVaultFile(vaultHandle, candidatePath);
      return { fileHandle, resolvedPath: candidatePath };
    } catch (err) {
      console.error(`[P2P Host] Error accessing path: ${candidatePath}`, err);
    }
  }
  return null;
}

function yieldForUi(): Promise<void> {
  return new Promise<void>((resolve) => {
    if (typeof requestAnimationFrame !== "undefined") {
      requestAnimationFrame(() => resolve());
    } else {
      setTimeout(resolve, 0);
    }
  });
}

async function sendFilePayload(
  connection: P2PConnection,
  requestId: string,
  mimeType: string,
  arrayBuffer: ArrayBuffer,
): Promise<void> {
  const totalChunks = Math.ceil(arrayBuffer.byteLength / CHUNK_SIZE);
  if (totalChunks <= 1) {
    connection.send({
      type: "FILE_RESPONSE",
      requestId,
      found: true,
      mime: mimeType,
      data: arrayBuffer,
      chunkIndex: 0,
      totalChunks: 1,
    });
    return;
  }

  for (let i = 0; i < totalChunks; i++) {
    const start = i * CHUNK_SIZE;
    const end = Math.min(start + CHUNK_SIZE, arrayBuffer.byteLength);
    connection.send({
      type: "FILE_RESPONSE",
      requestId,
      found: true,
      mime: mimeType,
      data: arrayBuffer.slice(start, end),
      chunkIndex: i,
      totalChunks,
    });
    if (i % 10 === 0) {
      await yieldForUi();
    }
  }
}

export class FileHandler extends BaseHandler {
  canHandle(message: P2PMessage): boolean {
    return message.type === "GET_FILE";
  }

  async handle(
    message: P2PMessage,
    connection: P2PConnection,
    context: P2PHandlerContext,
  ): Promise<void> {
    if (message.type !== "GET_FILE") return;

    const { path, requestId } = message;

    try {
      debugStore.log(`[P2P Host] Handling file request for: ${path}`);
      const candidatePaths = resolveAllowedGuestFilePaths(path, context);
      if (candidatePaths.length === 0) {
        connection.send({ type: "FILE_RESPONSE", requestId, found: false });
        return;
      }

      const vaultHandle = await context.vault.getActiveVaultHandle();
      if (!vaultHandle) {
        console.error("[P2P Host] No active vault handle!");
        connection.send({ type: "FILE_RESPONSE", requestId, found: false });
        return;
      }

      const resolved = await resolveFirstAllowlistedFile(
        vaultHandle,
        candidatePaths,
      );
      if (!resolved) {
        connection.send({ type: "FILE_RESPONSE", requestId, found: false });
        return;
      }

      const file = await resolved.fileHandle.getFile();
      const arrayBuffer = await file.arrayBuffer();
      const mimeType = inferMimeType(file, resolved.resolvedPath);
      await sendFilePayload(connection, requestId, mimeType, arrayBuffer);
    } catch (err) {
      console.error("[P2P Host] Failed to serve file:", path, err);
      connection.send({ type: "FILE_RESPONSE", requestId, found: false });
    }
  }
}
