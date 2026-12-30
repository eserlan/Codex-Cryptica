export {
  assertExpectedVaultId,
  isEnvelopeCurrent,
  makeScopedReceiptKey,
  makeScopedRevision,
  resolveRequestScope,
  verifyScopedRevision,
  verifyStoredChangeGrant,
  type ImmutableRequestScope,
  type ScopeContext,
  type ScopeValidationResult,
  type VaultAccessAvailability,
  type VaultAccessProvider,
  type VaultAccessStatus,
  type VaultAvailabilityState,
} from "./scope";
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
export {
  ConnectRequests,
  type ConnectRequest,
  type ConnectRequestFailure,
} from "./connect-request";
export { ChatBridgeConnection } from "./connection";
export {
  connectionsOf,
  toEntityImageDiscoverySource,
  toSharedNote,
} from "./entries";
export {
  DEFAULT_LIST_IMAGES_LIMIT,
  formatListEntityImagesPage,
  MAX_LIST_IMAGES_LIMIT,
  parseListEntityImagesArgs,
  summarizeEntityImages,
  type EntityImageDiscoverySource,
  type EntityImageSummary,
  type ListEntityImagesRequest,
  type ListEntityImagesResponse,
} from "./image-discovery";
export {
  handleGetEntityImagePreview,
  handleStageEntityImageExport,
  type OutboundImageDependencies,
  type StageOutboundExportDependencies,
} from "./image-outbound";
export {
  addVaultGrant,
  buildRelayGrantSyncPayload,
  createEmptyGrantRegistry,
  createLegacyMigratedRegistry,
  effectiveGrantScope,
  GrantRegistryError,
  isGrantActive,
  registerConnectionWithGrant,
  renewConnectionExpiry,
  revokeAllGrants,
  revokeConnection,
  revokeVaultAcrossConnections,
  revokeVaultGrant,
  updateVaultGrantScope,
  validateRelayGrantSummary,
  type AddVaultGrantInput,
  type GrantRegistryErrorCode,
  type LegacyMigrationInput,
  type LegacyShareInput,
  type RegisterConnectionInput,
  type RevokeConnectionInput,
  type RevokeVaultGrantInput,
  type UpdateVaultGrantScopeInput,
} from "./grants";
export { aggregateLabels } from "./labels";
export type {
  BridgeDependencies,
  BridgeEndReason,
  BridgeSocket,
  BridgeState,
  BridgeStatus,
  EncodedPreviewImage,
  NoteSource,
  OutboundEntityImageAsset,
  OutboundImageReader,
  OutboundImageReaderResult,
  PreviewImageEncoder,
  PreviewImageEncoderResult,
  RelayProof,
  SavedShare,
  SharedConnection,
  SharedNote,
  ShareGrant,
  VaultLabelSummary,
  VaultNoteSummary,
  VaultScopedNoteSource,
} from "./types";
export {
  normalizeParentId,
  revisionOf,
  revisionOfScoped,
  type CommitNote,
} from "./edits";
export {
  applyLabelMutation,
  type CommitLabels,
  type LabelEdit,
  type LabelEditResult,
} from "./label-edits";
export {
  isSubdirectoryBacked,
  wouldCreateCycle,
  type CommitMove,
  type MoveEdit,
  type MoveEditResult,
  type MoveRefusalReason,
} from "./move-edits";
export {
  canonicalAddImagePayload,
  ImageMutations,
  type CommitEntityImage,
  type DetachEntityImage,
  type EntityImageMutationResult,
  type EntityImageSnapshot,
  type ImageMutationsDependencies,
  type PrepareEntityImageResult,
  type UpdateEntityImage,
} from "./image-mutations";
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
