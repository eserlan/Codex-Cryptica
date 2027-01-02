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
  MAX_STORED_CHANGES,
  type AddResult,
  type StoredChange,
  type StoredVault,
} from "./changes";
export { areSameLinks, hasLink, linksTo, normalTitle } from "./links";
export {
  planRelationshipEdit,
  type CommitRelationship,
  type RelationshipRefusal,
  type RelationshipRefusalReason,
} from "./relationship-edits";
export {
  CHANGE_RECEIPT_TTL_MS,
  changeIdentityKey,
  classifyRequestReplay,
  findMatchingReceipt,
  hashChangePayload,
  matchesChangeIdentity,
  MAX_CHANGE_RECEIPTS,
  pruneReceipts,
  upsertReceipt,
  type ChangeReceipt,
  type ChangeReceiptKind,
  type ChangeReceiptOutcome,
  type RequestReplayClassification,
} from "./change-receipts";
export { SkippedChanges, touchedKeys } from "./skipped-changes";
export { answerIfOutdated } from "./outdated-app";
export {
  buildClientConnectQuery,
  buildHandlerErrorReply,
  buildOutdatedReply,
  buildStructuredErrorReply,
  buildWorkerMetaFields,
  CHAT_BRIDGE_PROTOCOL_VERSION,
  classifySafeErrorReason,
  CLIENT_CAPABILITIES,
  makeClientDiagnostics,
  sanitizeClientVersion,
  type ClientCapability,
  type ClientResponder,
  type SafeClientDiagnostics,
  type StructuredErrorCode,
} from "./capabilities";
export {
  ConnectRequests,
  type ConnectRequest,
  type ConnectRequestFailure,
} from "./connect-request";
export { type CreateRecord } from "./creations";
export { ChatBridgeConnection } from "./connection";
export {
  optionalEntryFields,
  connectionsOf,
  toEntityImageDiscoverySource,
  toSharedNote,
  type VaultEntry,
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
  buildImageReadinessAck,
  OUTBOUND_TAB_OFFLINE_MESSAGE,
  resolveScopedImageProbeReply,
  type DirectImageReadinessAck,
  type ImageReadinessAck,
  type ImageReadinessInput,
  type OutboundImageReadinessAck,
  type OutboundProbeKind,
  type ScopedImageProbeOptions,
} from "./outbound-readiness";
export { toSharedMap, type SharedMap } from "./map-reads";
export {
  buildMapCoordinateSpace,
  handleStageMapImageExport,
  type MapCoordinateSpace,
  type StageMapExportDependencies,
} from "./map-export";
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
  BridgeEndDetail,
  BridgeEndReason,
  BridgeSocket,
  BridgeState,
  BridgeStatus,
  EncodedPreviewImage,
  ListNotesOptions,
  MapPreviewReader,
  MapPreviewReaderResult,
  NoteSource,
  OutboundEntityImageAsset,
  OutboundImageReader,
  OutboundImageReaderResult,
  PreviewImageEncoder,
  PreviewImageEncoderResult,
  ReadNoteOptions,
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
  canonicalEditPayload,
  makeEntityFieldReadRevision,
  normalizeParentId,
  revisionOf,
  revisionOfScoped,
  type CommitNote,
} from "./edits";
export {
  isFieldProofAuthorizedFor,
  splitRevisionProofSuffix,
} from "./entity-revision";
export {
  applyAliasMutation,
  planTitleRenameAliases,
  type AliasEdit,
  type AliasEditResult,
  type CommitAliases,
  type TitleRenameAliasesResult,
} from "./alias-edits";
export {
  applyLabelMutation,
  type CommitLabels,
  type LabelEdit,
  type LabelEditResult,
} from "./label-edits";
export {
  validateMoveDestination,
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
  type CommitMapImage,
  type CommitMapImageResult,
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
export {
  answerVaultAvailabilityProbe,
  createActiveOnlyVaultAccessProvider,
  filterActiveGrants,
  handleGetActiveVault,
  handleListVaults,
  handleSwitchVault,
  makeVaultNotAuthorisedError,
  normalizeVaultAvailability,
  parseSelectionState,
  reconcileSelectionWithGrants,
  resolveAuthorisedVaultAvailability,
  resolveEffectiveActiveGrant,
  serializeSelectionState,
  SessionVaultContextManager,
  toSelectionState,
  type AuthorisedVaultGrant,
  type AvailabilitySource,
  type GetActiveVaultOptions,
  type ListVaultsOptions,
  type SessionVaultSelection,
  type SwitchVaultOptions,
  type SwitchVaultOutcome,
  type VaultSelectionStore,
} from "./vault-context";
