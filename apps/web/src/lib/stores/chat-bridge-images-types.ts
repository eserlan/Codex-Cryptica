import type {
  AddEntityImageInput,
  EntityImageAttachment,
  ImageTransferRole,
} from "schema";
import type { VaultStore } from "./vault.svelte";

export type VaultImageWriteTarget = Pick<
  VaultStore,
  | "activeVaultId"
  | "defaultVisibility"
  | "isGuest"
  | "isInitialized"
  | "entities"
  | "loadEntityContent"
  | "isContentVerified"
  | "commitEntityConditionally"
  | "saveImageToVault"
  | "getActiveVaultHandle"
>;

export type VaultEntity = VaultImageWriteTarget["entities"][string];

export type UndoEntityImageTarget = Pick<
  VaultImageWriteTarget,
  | "activeVaultId"
  | "isGuest"
  | "isInitialized"
  | "entities"
  | "loadEntityContent"
  | "isContentVerified"
  | "commitEntityConditionally"
  | "getActiveVaultHandle"
>;

export interface PreviousPrimaryFields {
  image?: string;
  thumbnail?: string;
  imageFocus?: VaultEntity["imageFocus"];
  imageArtDirection?: VaultEntity["imageArtDirection"];
}

export interface AddedEntityImageUndoInfo {
  vaultId: string;
  entityId: string;
  entityTitle: string;
  role: AddEntityImageInput["role"];
  addedImageId: string;
  addedImagePath: string;
  previousPrimary: PreviousPrimaryFields;
}

export interface UpdatedEntityImageUndoInfo {
  vaultId: string;
  entityId: string;
  entityTitle: string;
  imageId: string;
  role: ImageTransferRole;
  replacedBytes: boolean;
  previousAttachment: EntityImageAttachment;
  writtenAttachment: EntityImageAttachment;
  writtenImagePath: string;
  previousPrimary: PreviousPrimaryFields;
  writtenPrimary: PreviousPrimaryFields;
  changedPrimary: boolean;
  wasLegacyVirtual: boolean;
  previousIndex: number;
  writtenIndex: number;
}

export interface DetachedEntityImageUndoInfo {
  vaultId: string;
  entityId: string;
  entityTitle: string;
  role: ImageTransferRole;
  detachedAttachment: EntityImageAttachment;
  originalIndex: number;
  clearedPrimary: boolean;
  previousPrimary: PreviousPrimaryFields;
  writtenPrimary: PreviousPrimaryFields;
}

export interface VaultEntityImageWriterOptions {
  deleteFile?: (
    path: string[],
    root: FileSystemDirectoryHandle,
    vaultId?: string,
  ) => Promise<void>;
  readStoredBlob?: (
    path: string[],
    root: FileSystemDirectoryHandle,
  ) => Promise<Blob>;
  now?: () => number;
  createImageId?: () => string;
  createReplacementSuffix?: (imageId: string) => string;
  onAdded?: (undo: AddedEntityImageUndoInfo) => void;
  onUpdated?: (undo: UpdatedEntityImageUndoInfo) => void;
  onDetached?: (undo: DetachedEntityImageUndoInfo) => void;
}

export interface PreparedUpdateCommit {
  entityTitle: string;
  previousAttachment: EntityImageAttachment;
  attachment: EntityImageAttachment;
  previousPrimary: PreviousPrimaryFields;
  writtenPrimary: PreviousPrimaryFields;
  changedPrimary: boolean;
  wasLegacyVirtual: boolean;
  previousIndex: number;
  writtenIndex: number;
  provenanceReset: boolean;
  noChangeRevision?: string;
  noChangeIsPrimary?: boolean;
}
