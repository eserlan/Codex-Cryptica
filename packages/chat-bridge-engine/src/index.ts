export {
  answerInBackground,
  storedVault,
  type BackgroundShare,
  type OpenedVault,
} from "./background";
export {
  hasLink,
  MAX_STORED_CHANGES,
  normalTitle,
  type AddResult,
  type StoredChange,
  type StoredVault,
} from "./changes";
export { ChatBridgeConnection } from "./connection";
export { connectionsOf, toSharedNote } from "./entries";
export { aggregateLabels } from "./labels";
export type {
  BridgeDependencies,
  BridgeEndReason,
  BridgeSocket,
  BridgeState,
  BridgeStatus,
  NoteSource,
  SavedShare,
  SharedConnection,
  SharedNote,
  ShareGrant,
  VaultLabelSummary,
  VaultNoteSummary,
} from "./types";
export type { CommitNote } from "./edits";
export {
  applyLabelMutation,
  type CommitLabels,
  type LabelEdit,
  type LabelEditResult,
} from "./label-edits";
export {
  buildImageTransferHandoffUrl,
  createTransferId,
  formatStoredTransferRequestReply,
  formatTransferStatusReply,
  ImageTransfers,
  InMemoryTransferSessionStore,
  submitTransferBytes,
  type ConsumeTransferResult,
  type ImageTransfersDependencies,
  type StagedTransferPayload,
  type SubmitTransferBytesResult,
  type TransferAssetMetadata,
  type TransferSessionBinding,
  type TransferSessionRecord,
  type TransferSessionStore,
  type VerifyPreparedImageResult,
} from "./image-transfers";
export {
  computeSha256Hex,
  parseImageHeaderDimensions,
  sniffImageMagicBytes,
  validateImageIntakeBytes,
  type ImageIntakeValidationResult,
  type ValidatedImageMeta,
} from "./image-validation";
