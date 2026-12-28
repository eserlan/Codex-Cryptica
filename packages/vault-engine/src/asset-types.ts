export interface SaveImageOptions {
  /** Optional collision-free suffix (e.g. attachment ID) appended to the base filename. */
  uniqueSuffix?: string;
  /** Optional WebP encoding quality passed to `convertToWebP`. */
  quality?: number;
  /** When true, return stored asset sha256/mimeType/dimensions alongside `{ image, thumbnail }`. */
  includeMetadata?: boolean;
}

export interface SavedVaultImageResult {
  image: string;
  thumbnail: string;
  sha256?: string;
  mimeType?: "image/webp" | "image/png" | "image/jpeg";
  width?: number;
  height?: number;
}

export interface IImageProcessor {
  convertToWebP(blob: Blob, quality?: number): Promise<Blob>;
  generateThumbnail(blob: Blob, size: number): Promise<Blob>;
  getImageDimensions?(
    blob: Blob,
  ): Promise<{ width: number; height: number } | undefined>;
}

export interface IAssetIOAdapter {
  writeOpfsFile(
    path: string[],
    content: string | Blob | File,
    root: FileSystemDirectoryHandle,
    vaultId?: string,
  ): Promise<void>;
  readOpfsBlob(path: string[], root: FileSystemDirectoryHandle): Promise<Blob>;
  getDirectoryHandle(
    root: FileSystemDirectoryHandle,
    path: string[],
    create?: boolean,
  ): Promise<FileSystemDirectoryHandle>;
  isNotFoundError(err: any): boolean;
  /** Removes a file, and does nothing when it is already gone. */
  deleteFile?(
    path: string[],
    root: FileSystemDirectoryHandle,
    vaultId?: string,
  ): Promise<void>;
}

/**
 * Whether the browser can load a URL as a plain image, which needs no CORS
 * headers. `unknown` when it cannot be told (no browser, or it took too long).
 */
export type ImageProbe = (
  url: string,
) => Promise<"loaded" | "failed" | "unknown">;
