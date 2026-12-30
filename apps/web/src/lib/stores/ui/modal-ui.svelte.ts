import type {
  AspectRatio,
  Entity,
  ImagePromptEnrichmentMode,
  ImagePromptFallbackReason,
  ThemeResolutionSource,
} from "schema";
import {
  toEntityDetailTab,
  type EntityDetailTab,
} from "#lib/components/entity-detail/detail-tabs.js";
import { sessionModeStore } from "./session-mode.svelte";
import { vault } from "#lib/stores/vault.svelte.js";
import { isVaultReadyForGenerators } from "#lib/stores/vault/readiness.js";
import {
  LightboxStore,
  lightboxStore,
  type LightboxOriginRect,
  type LightboxState,
} from "./lightbox.svelte";

export type SettingsTab =
  | "vault"
  | "intelligence"
  | "schema"
  | "templates"
  | "theme"
  | "publishing"
  | "about"
  | "help";

export type ImagePromptReviewTarget =
  | { kind: "entity"; id: string; title: string }
  | { kind: "message"; id: string; title: string; entityId?: string };

export interface ImagePromptReviewMeta {
  enrichmentMode?: ImagePromptEnrichmentMode;
  fallbackReason?: ImagePromptFallbackReason;
  themeResolutionSource?: ThemeResolutionSource;
  visualAnchors?: string[];
  isSavedPrompt?: boolean;
}

export function pickImagePromptProvenance(
  source?: Partial<ImagePromptReviewMeta>,
): ImagePromptReviewMeta | undefined {
  if (!source) return undefined;
  const next: ImagePromptReviewMeta = {};
  if (source.enrichmentMode) next.enrichmentMode = source.enrichmentMode;
  if (source.fallbackReason) next.fallbackReason = source.fallbackReason;
  if (source.themeResolutionSource) {
    next.themeResolutionSource = source.themeResolutionSource;
  }
  if (source.visualAnchors) next.visualAnchors = source.visualAnchors;
  return Object.keys(next).length > 0 ? next : undefined;
}

export class ModalUIStore {
  constructor(
    private readonly lightboxState: LightboxStore = new LightboxStore(),
  ) {}

  private canOpenGenerators() {
    return !sessionModeStore.isGuestMode && isVaultReadyForGenerators(vault);
  }

  showSettings = $state(false);
  activeSettingsTab = $state<SettingsTab>("vault");
  requestedSettingsSection = $state<string | null>(null);
  showCanvasSelector = $state(false);
  pendingCanvasEntities = $state<string[]>([]);
  isImporting = $state(false);
  showDiceModal = $state(false);
  /** A tab Play Tools was asked to open on; the window clears it once shown. */
  requestedDiceTab = $state<"dice" | "decks" | null>(null);
  activePresentationManagerSchema = $state<
    import("schema").StatSheetTemplate | null
  >(null);
  presentationEditorState = $state<{
    open: boolean;
    schema: import("schema").StatSheetTemplate | null;
    template: import("schema").PresentationTemplate | null;
    duplicate: boolean;
  }>({
    open: false,
    schema: null,
    template: null,
    duplicate: false,
  });

  // Set to signal that the entity-creation form should open. A latching flag
  // (not a counter) because on mobile VaultControls mounts only after the
  // drawer opens, so it must be able to consume a request raised pre-mount.
  pendingCreateEntity = $state(false);
  // Optional date to pre-fill start_date when pendingCreateEntity is raised
  // from a calendar double-click. Cleared when the flag is consumed.
  pendingCreateDate = $state<{
    year: number;
    month: number;
    day: number;
  } | null>(null);

  // Mobile-only bottom sheet for creating entities
  showMobileCreateSheet = $state(false);

  showZenMode = $state(false);
  zenModeEntityId = $state<string | null>(null);
  lastAppPath = $state<string | null>(null);
  zenModeActiveTab = $state<EntityDetailTab>("overview");

  mergeDialog = $state<{
    open: boolean;
    sourceIds: string[];
  }>({
    open: false,
    sourceIds: [],
  });

  bulkLabelDialog = $state<{
    open: boolean;
    entityIds: string[];
  }>({
    open: false,
    entityIds: [],
  });

  get lightbox(): LightboxState {
    return this.lightboxState.state;
  }

  set lightbox(value: LightboxState) {
    this.lightboxState.state = value;
  }

  soundBite = $state<{
    show: boolean;
    entityId: string | null;
  }>({
    show: false,
    entityId: null,
  });

  relatedEntityDialog = $state<{
    open: boolean;
    sourceEntityId: string | null;
  }>({
    open: false,
    sourceEntityId: null,
  });

  parentPickerDialog = $state<{
    open: boolean;
    entityId: string | null;
  }>({
    open: false,
    entityId: null,
  });

  vaultThemePrompt = $state<{
    open: boolean;
    vaultId: string | null;
  }>({
    open: false,
    vaultId: null,
  });

  showVaultSwitcher = $state(false);
  vaultSwitcherIntent = $state<"create" | "open" | null>(null);
  showShare = $state(false);

  imagePromptReview = $state<{
    open: boolean;
    target: ImagePromptReviewTarget | null;
    prompt: string;
    /** Negative terms, shown read-only; delivery format is provider-specific. */
    negativeTerms: string[];
    /**
     * The composed framing. Not recoverable from the prompt text, and a
     * provider that takes explicit dimensions needs it, so it rides along with
     * the reviewed prompt rather than being recomposed.
     */
    aspectRatio?: AspectRatio;
    meta?: ImagePromptReviewMeta;
  }>({
    open: false,
    target: null,
    prompt: "",
    negativeTerms: [],
  });

  revisionDialog = $state<{
    open: boolean;
    entityId: string | null;
    instructions: string;
  }>({
    open: false,
    entityId: null,
    instructions: "",
  });

  /** A chat client asks to use a vault. Set by `chatBridgeConnect`. */
  showChatConnect = $state(false);

  imageTransferDialog = $state<{
    open: boolean;
    transferId: string | null;
  }>({
    open: false,
    transferId: null,
  });

  silhouettePickerState = $state<{
    onImageChange?: (path: string) => void;
    open: boolean;
    entity: Entity | null;
  }>({
    open: false,
    entity: null,
  });

  portraitPickerState = $state<{
    onImageChange?: (path: string) => void;
    open: boolean;
    entity: Entity | null;
  }>({
    open: false,
    entity: null,
  });

  // Derived properties for backwards compatibility
  get readModeNodeId() {
    return this.zenModeEntityId;
  }
  set readModeNodeId(value: string | null) {
    this.zenModeEntityId = value;
  }

  get showReadModal() {
    return this.showZenMode;
  }

  openMergeDialog(sourceIds: string[]) {
    this.mergeDialog = { open: true, sourceIds };
  }

  closeMergeDialog() {
    this.mergeDialog = { open: false, sourceIds: [] };
  }

  openBulkLabelDialog(entityIds: string[]) {
    this.bulkLabelDialog = { open: true, entityIds };
  }

  closeBulkLabelDialog() {
    this.bulkLabelDialog = { open: false, entityIds: [] };
  }

  openLightbox(
    imageUrl: string,
    title?: string,
    originRect?: LightboxOriginRect | null,
    imagePath?: string,
    onRelease?: () => void,
  ) {
    this.lightboxState.open(imageUrl, title, originRect, imagePath, onRelease);
  }

  closeLightbox() {
    this.lightboxState.close();
  }

  openSoundBite(entityId: string) {
    this.soundBite = { show: true, entityId };
  }

  closeSoundBite() {
    this.soundBite = { show: false, entityId: null };
  }

  closeRelatedEntityDialog() {
    this.relatedEntityDialog = { open: false, sourceEntityId: null };
  }

  openParentPicker(entityId: string) {
    this.parentPickerDialog = { open: true, entityId };
  }

  closeParentPicker() {
    this.parentPickerDialog = { open: false, entityId: null };
  }

  openVaultThemePrompt(vaultId: string) {
    this.vaultThemePrompt = { open: true, vaultId };
  }

  closeVaultThemePrompt() {
    this.vaultThemePrompt = { open: false, vaultId: null };
  }

  // In-app RPG generator workflow (see specs/131-in-app-rpg-generators).
  generatorWorkflow = $state<{
    open: boolean;
    launchMode: "workspace" | "contextual";
    sourceEntityId: string | null;
    generatorId: string | null;
    prefillDate?: { year: number; month: number; day: number } | null;
    autoGenerate: boolean;
    initialPrompt?: string | null;
  }>({
    open: false,
    launchMode: "workspace",
    sourceEntityId: null,
    generatorId: null,
    prefillDate: null,
    autoGenerate: false,
    initialPrompt: null,
  });

  /** Open the unified generator workflow from the campaign workspace. */
  openGeneratorWorkflow(
    generatorId: string | null = null,
    prefillDate: { year: number; month: number; day: number } | null = null,
  ) {
    if (!this.canOpenGenerators()) return;
    this.generatorWorkflow = {
      open: true,
      launchMode: "workspace",
      sourceEntityId: null,
      generatorId,
      prefillDate,
      autoGenerate: false,
      initialPrompt: null,
    };
  }

  /** Stat block import (ToV). Opens for a target entity, or for a new entity when none is given. */
  statBlockImport = $state<{ open: boolean; entityId: string | null }>({
    open: false,
    entityId: null,
  });

  openStatBlockImport(options: { entityId?: string } = {}) {
    this.statBlockImport = { open: true, entityId: options.entityId ?? null };
  }

  closeStatBlockImport() {
    this.statBlockImport = { open: false, entityId: null };
  }

  /** Open the unified generator workflow seeded from a source entity. */
  openGeneratorWorkflowForEntity(
    sourceEntityId: string,
    generatorId: string | null = null,
  ) {
    if (!this.canOpenGenerators()) return;
    this.generatorWorkflow = {
      open: true,
      launchMode: "contextual",
      sourceEntityId,
      generatorId,
      prefillDate: null,
      autoGenerate: false,
      initialPrompt: null,
    };
  }

  /**
   * Open the generator workflow from the Guided Mode intent-first `+ Create`
   * menu: generates immediately with inferred context, default options, and
   * optional initial prompt text from the user.
   */
  openIntentGeneratorWorkflow(
    generatorId: string,
    sourceEntityId: string | null = null,
    initialPrompt: string | null = null,
  ) {
    if (!this.canOpenGenerators()) return;
    this.generatorWorkflow = {
      open: true,
      launchMode: sourceEntityId ? "contextual" : "workspace",
      sourceEntityId,
      generatorId,
      prefillDate: null,
      autoGenerate: true,
      initialPrompt,
    };
  }

  closeGeneratorWorkflow() {
    this.generatorWorkflow = {
      open: false,
      launchMode: "workspace",
      sourceEntityId: null,
      generatorId: null,
      prefillDate: null,
      autoGenerate: false,
      initialPrompt: null,
    };
  }

  /** The Utilities list (#5459). */
  showUtilities = $state(false);

  openUtilities() {
    this.showUtilities = true;
  }

  closeUtilities() {
    this.showUtilities = false;
  }

  /** The Prepare hub (#5458). */
  showPrepare = $state(false);

  openPrepare() {
    this.showPrepare = true;
  }

  closePrepare() {
    this.showPrepare = false;
  }

  // Guided Mode intent-first `+ Create` menu (#1909).
  showIntentCreateMenu = $state(false);

  openIntentCreateMenu() {
    if (!this.canOpenGenerators()) return;
    this.showIntentCreateMenu = true;
  }

  closeIntentCreateMenu() {
    this.showIntentCreateMenu = false;
  }

  // Guided Mode Quick Start (#1909). Tracked globally (not local component
  // state) so the first-run orchestrator can see it via `isAnyModalOpen` and
  // avoid stacking the "initial-onboarding" tour on top of it.
  showQuickStartModal = $state(false);

  /**
   * Quick Start's in-progress choices, kept here rather than in the component
   * so closing the dialog to check something doesn't silently reset them.
   * Store state, not module state: this stays per-tab, cannot leak across a
   * server render, and resets cleanly between tests.
   */
  quickStartDraft = $state<{ themeId: string | null; premise: string }>({
    themeId: null,
    premise: "",
  });

  openQuickStartModal() {
    this.showQuickStartModal = true;
  }

  closeQuickStartModal() {
    this.showQuickStartModal = false;
  }

  requestCreateEntity(
    date?: { year: number; month: number; day: number } | null,
  ) {
    this.pendingCreateDate = date ?? null;
    this.pendingCreateEntity = true;
  }

  openVaultSwitcher(intent: "create" | "open" | null = null) {
    this.vaultSwitcherIntent = intent;
    this.showVaultSwitcher = true;
  }

  closeVaultSwitcher() {
    this.showVaultSwitcher = false;
    this.vaultSwitcherIntent = null;
  }

  openShare() {
    this.showShare = true;
  }

  closeShare() {
    this.showShare = false;
  }

  openImagePromptReview(
    target: ImagePromptReviewTarget,
    prompt: string,
    negativeTerms: string[] = [],
    aspectRatio?: AspectRatio,
    meta?: ImagePromptReviewMeta,
  ) {
    this.imagePromptReview = {
      open: true,
      target,
      prompt,
      negativeTerms,
      aspectRatio,
      meta,
    };
  }

  closeImagePromptReview() {
    this.imagePromptReview = {
      open: false,
      target: null,
      prompt: "",
      negativeTerms: [],
      aspectRatio: undefined,
      meta: undefined,
    };
  }

  openRevisionDialog(entityId: string) {
    this.revisionDialog = {
      open: true,
      entityId,
      instructions: "",
    };
  }

  closeRevisionDialog() {
    this.revisionDialog = {
      open: false,
      entityId: null,
      instructions: "",
    };
  }

  openImageTransfer(transferId: string) {
    this.imageTransferDialog = {
      open: true,
      transferId,
    };
  }

  closeImageTransfer() {
    this.imageTransferDialog = {
      open: false,
      transferId: null,
    };
  }

  openCanvasSelection(pendingEntities: string[]) {
    this.pendingCanvasEntities = pendingEntities;
    this.showCanvasSelector = true;
  }

  closeCanvasSelection() {
    this.showCanvasSelector = false;
    this.pendingCanvasEntities = [];
  }

  openSettings(tab: SettingsTab = "vault", sectionId?: string) {
    this.activeSettingsTab = tab;
    this.requestedSettingsSection = sectionId ?? null;
    this.showSettings = true;
  }

  closeSettings() {
    this.showSettings = false;
    this.requestedSettingsSection = null;
  }

  openDiceModal(tab: "dice" | "decks") {
    this.requestedDiceTab = tab;
    this.showDiceModal = true;
  }

  toggleSettings(tab: SettingsTab = "vault") {
    if (this.showSettings && this.activeSettingsTab === tab) {
      this.showSettings = false;
    } else {
      this.activeSettingsTab = tab;
      this.showSettings = true;
    }
  }

  openZenMode(entityId: string, tab: EntityDetailTab = "overview") {
    this.zenModeEntityId = entityId;
    this.zenModeActiveTab = toEntityDetailTab(tab);
    this.showZenMode = true;
  }

  closeZenMode() {
    this.showZenMode = false;
    this.zenModeEntityId = null;
    this.zenModeActiveTab = "overview";
  }

  openReadMode(nodeId: string) {
    this.openZenMode(nodeId);
  }

  closeReadMode() {
    this.closeZenMode();
  }

  openSilhouettePicker(entity: Entity, onImageChange?: (path: string) => void) {
    this.silhouettePickerState = {
      open: true,
      onImageChange,
      entity,
    };
  }

  closeSilhouettePicker() {
    this.silhouettePickerState = {
      open: false,
      entity: null,
    };
  }

  openPortraitPicker(entity: Entity, onImageChange?: (path: string) => void) {
    this.portraitPickerState = {
      open: true,
      onImageChange,
      entity,
    };
  }

  closePortraitPicker() {
    this.portraitPickerState = {
      open: false,
      entity: null,
    };
  }

  /** Overlays that take over the screen (the first group of open-state checks). */
  get overlayDialogOpen(): boolean {
    return [
      this.showMobileCreateSheet,
      this.showSettings,
      this.showZenMode,
      this.showDiceModal,
      this.showCanvasSelector,
      this.mergeDialog.open,
      this.bulkLabelDialog.open,
      this.relatedEntityDialog.open,
      this.parentPickerDialog.open,
      this.vaultThemePrompt.open,
    ].some(Boolean);
  }

  /** Panels, dialogs and workflows (the second group of open-state checks). */
  get panelDialogOpen(): boolean {
    return [
      this.showVaultSwitcher,
      this.showShare,
      this.imagePromptReview.open,
      this.lightbox.show,
      this.soundBite.show,
      this.revisionDialog.open,
      this.imageTransferDialog.open,
      this.showChatConnect,
      this.generatorWorkflow.open,
      this.statBlockImport.open,
      this.showIntentCreateMenu,
      this.showUtilities,
      this.showPrepare,
      this.showQuickStartModal,
      this.silhouettePickerState.open,
      this.portraitPickerState.open,
    ].some(Boolean);
  }

  get isAnyModalOpen() {
    return this.overlayDialogOpen || this.panelDialogOpen;
  }
}

// The version suffix must be bumped whenever the shape of ModalUIStore changes
// (new $state fields added/removed). This ensures Vite HMR never serves a
// cached instance that predates the current class definition — which would
// cause new properties to be undefined and their reactive assignments to be
// silently dropped.
const KEY = "__codex_modal_ui_store__v20__";
export const modalUIStore: ModalUIStore =
  (globalThis as any)[KEY] ??
  ((globalThis as any)[KEY] = new ModalUIStore(lightboxStore));
