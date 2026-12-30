import type {
  IAssetIOAdapter,
  IImageProcessor,
  SavedVaultImageResult,
  SaveImageOptions,
} from "./asset-types";
import type { Clock } from "./runtime";

function sanitizeFilenamePart(value: string): string {
  return value.replace(/[^A-Za-z0-9._-]/g, "_");
}

function buildImageBaseName(
  entityId: string,
  timestamp: number,
  originalName?: string,
  uniqueSuffix?: string,
): string {
  const safeEntityId = sanitizeFilenamePart(entityId) || "entity";
  const safeSuffix = uniqueSuffix
    ? uniqueSuffix.replace(/[^A-Za-z0-9_-]/g, "")
    : "";
  const rawOriginal = originalName
    ? (originalName
        .split(/[\\/]/)
        .pop()
        ?.replace(/\.[^/.]+$/, "") ?? "")
    : "";
  const cleanOriginal = rawOriginal ? sanitizeFilenamePart(rawOriginal) : "";

  if (safeSuffix) {
    return cleanOriginal
      ? `${cleanOriginal}_${safeSuffix}`
      : `img_${safeEntityId}_${safeSuffix}`;
  }
  return cleanOriginal || `img_${safeEntityId}_${timestamp}`;
}

async function computeBlobSha256Hex(blob: Blob): Promise<string> {
  const buffer = await blob.arrayBuffer();
  const hash = new Uint8Array(await crypto.subtle.digest("SHA-256", buffer));
  return Array.from(hash, (byte) => byte.toString(16).padStart(2, "0")).join(
    "",
  );
}

function normalizeStoredMimeType(
  type: string,
): "image/webp" | "image/png" | "image/jpeg" {
  if (type === "image/png" || type === "image/jpeg" || type === "image/webp") {
    return type;
  }
  return "image/webp";
}

/** Vault image writes, local reads, and migration of resolved assets. */
export class AssetStorage {
  constructor(
    private ioAdapter: IAssetIOAdapter,
    private imageProcessor: IImageProcessor,
    private fetcher: typeof fetch,
    private clock: Clock,
  ) {}

  async saveImageToVault(
    vaultHandle: FileSystemDirectoryHandle | undefined,
    blob: Blob,
    entityId: string,
    originalName?: string,
    options?: SaveImageOptions,
  ): Promise<SavedVaultImageResult> {
    if (!vaultHandle) throw new Error("Vault not open");

    const timestamp = this.clock.now();
    const baseName = buildImageBaseName(
      entityId,
      timestamp,
      originalName,
      options?.uniqueSuffix,
    );
    const filename = `${baseName}.webp`;
    const thumbFilename = `${baseName}_thumb.webp`;

    // Convert original image to WebP and save
    const webpBlob =
      options?.quality !== undefined
        ? await this.imageProcessor.convertToWebP(blob, options.quality)
        : await this.imageProcessor.convertToWebP(blob);
    let mainWritten = false;
    let thumbWritten = false;
    try {
      await this.ioAdapter.writeOpfsFile(
        ["images", filename],
        webpBlob,
        vaultHandle,
        vaultHandle.name,
      );
      mainWritten = true;

      // Generate and save thumbnail
      const thumbnailBlob = await this.imageProcessor.generateThumbnail(
        blob,
        200,
      );
      await this.ioAdapter.writeOpfsFile(
        ["images", thumbFilename],
        thumbnailBlob,
        vaultHandle,
        vaultHandle.name,
      );
      thumbWritten = true;

      return await this.buildSavedImageResult(
        filename,
        thumbFilename,
        webpBlob,
        options?.includeMetadata,
      );
    } catch (error) {
      await this.cleanupWrittenImages(
        vaultHandle,
        mainWritten ? filename : undefined,
        thumbWritten ? thumbFilename : undefined,
      );
      throw error;
    }
  }

  private async buildSavedImageResult(
    filename: string,
    thumbFilename: string,
    webpBlob: Blob,
    includeMetadata?: boolean,
  ): Promise<SavedVaultImageResult> {
    const baseResult: SavedVaultImageResult = {
      image: `images/${filename}`,
      thumbnail: `images/${thumbFilename}`,
    };
    if (!includeMetadata) return baseResult;

    const sha256 = await computeBlobSha256Hex(webpBlob);
    const dimensions = this.imageProcessor.getImageDimensions
      ? await this.imageProcessor.getImageDimensions(webpBlob)
      : undefined;

    return {
      ...baseResult,
      sha256,
      mimeType: normalizeStoredMimeType(webpBlob.type),
      ...(dimensions
        ? { width: dimensions.width, height: dimensions.height }
        : {}),
    };
  }

  private async cleanupWrittenImages(
    vaultHandle: FileSystemDirectoryHandle,
    mainFilename?: string,
    thumbFilename?: string,
  ): Promise<void> {
    const deleteFile = this.ioAdapter.deleteFile;
    if (!deleteFile) return;
    for (const name of [thumbFilename, mainFilename]) {
      if (!name) continue;
      await deleteFile
        .call(this.ioAdapter, ["images", name], vaultHandle, vaultHandle.name)
        .catch(() => undefined);
    }
  }

  async readLocal(
    path: string,
    vaultHandle?: FileSystemDirectoryHandle,
    fallbackHandle?: FileSystemDirectoryHandle,
  ): Promise<Blob | undefined> {
    const segments = assetSegments(path);
    let blob: Blob | undefined;
    if (vaultHandle) {
      try {
        blob = await this.ioAdapter.readOpfsBlob(segments, vaultHandle);
      } catch (error) {
        if (!fallbackHandle) throw error;
      }
    }
    if (!blob && fallbackHandle) {
      blob = await this.ioAdapter.readOpfsBlob(segments, fallbackHandle);
    }
    return blob;
  }

  async ensureAssetPersisted(
    path: string,
    vaultHandle: FileSystemDirectoryHandle,
    resolve: (path: string) => Promise<string>,
    fileFetcher?: (path: string) => Promise<Blob>,
  ): Promise<void> {
    if (!path) return;
    const cleanPath = path.trim();
    if (/^(data:|blob:|https?:)/i.test(cleanPath)) return;
    const segments = assetSegments(cleanPath);
    if (await this.exists(segments, vaultHandle)) return;
    const blob = await this.readResolvedSource(
      await resolve(cleanPath),
      fileFetcher,
    );
    if (!blob) return;
    await this.ioAdapter.writeOpfsFile(
      segments,
      blob,
      vaultHandle,
      vaultHandle.name,
    );
    console.log(`[AssetManager] Migrated asset to vault: ${cleanPath}`);
  }

  private async exists(
    segments: string[],
    root: FileSystemDirectoryHandle,
  ): Promise<boolean> {
    try {
      await this.ioAdapter.readOpfsBlob(segments, root);
      return true;
    } catch {
      return false;
    }
  }

  private async readResolvedSource(
    source: string,
    fileFetcher?: (path: string) => Promise<Blob>,
  ): Promise<Blob | undefined> {
    if (source && source.startsWith("blob:")) {
      try {
        const response = await this.fetcher(source);
        return await response.blob();
      } catch (err) {
        console.warn(`[AssetManager] Failed to fetch blob from ${source}`, err);
      }
    } else if (source && !source.startsWith("http") && fileFetcher) {
      try {
        return await fileFetcher(source);
      } catch (err) {
        console.warn(
          `[AssetManager] Failed to fetch via fileFetcher: ${source}`,
          err,
        );
      }
    }
  }
}

function assetSegments(path: string): string[] {
  return path
    .replace(/^(\.\/|\/)/, "")
    .split("/")
    .filter((segment) => segment && segment !== ".");
}
