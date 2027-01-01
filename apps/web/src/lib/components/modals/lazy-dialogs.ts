import { helpStore } from "#lib/stores/help.svelte.js";
import { searchStore } from "#lib/stores/search.svelte.js";
import { guestChatUI } from "#lib/stores/ui/guest-chat-ui.svelte.js";
import { loreMergeStore } from "#lib/stores/ui/lore-merge.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { reportPanelStore } from "#lib/stores/ui/report-panel.svelte.js";

export interface LazyDialog {
  /** Completes "Couldn't open …". */
  label: string;
  /** Puts the state back to closed, without recording that it was seen. */
  close: () => void;
}

const ui = modalUIStore;

/** The dialogs `GlobalModalProvider` downloads when they are first opened. */
export const LAZY_DIALOGS = {
  SearchModal: { label: "Search", close: () => searchStore.close() },
  ChangelogModal: {
    label: "What's new",
    close: () => (onboardingStore.showChangelog = false),
  },
  SettingsModal: { label: "Settings", close: () => ui.closeSettings() },
  ZenModeModal: { label: "this entry", close: () => ui.closeZenMode() },
  TourOverlay: {
    label: "the tour",
    // Not skipTour(), which would mark it as completed.
    close: () => (helpStore.activeTour = null),
  },
  MobileCreateEntitySheet: {
    label: "the new entry form",
    close: () => (ui.showMobileCreateSheet = false),
  },
  LoreMergeModal: {
    label: "the lore review",
    close: () => loreMergeStore.resolveRequest(null),
  },
  ConfirmationModal: {
    label: "the confirmation, so your action was cancelled",
    close: () => notificationStore.resolveConfirmation(false),
  },
  MergeNodesDialog: {
    label: "the merge window",
    close: () => ui.closeMergeDialog(),
  },
  BulkLabelDialog: {
    label: "the label window",
    close: () => ui.closeBulkLabelDialog(),
  },
  DiceModal: { label: "the dice", close: () => (ui.showDiceModal = false) },
  CanvasSelectionModal: {
    label: "the canvas list",
    close: () => ui.closeCanvasSelection(),
  },
  ReportPanel: { label: "the report", close: () => reportPanelStore.close() },
  SoundBiteModal: {
    label: "the sound bite",
    close: () => ui.closeSoundBite(),
  },
  RelatedEntityModal: {
    label: "the related entry form",
    close: () => ui.closeRelatedEntityDialog(),
  },
  ParentPickerModal: {
    label: "the parent list",
    close: () => ui.closeParentPicker(),
  },
  VaultSwitcherModal: {
    label: "the vault list",
    close: () => ui.closeVaultSwitcher(),
  },
  VaultThemePromptModal: {
    label: "the theme choices",
    close: () => ui.closeVaultThemePrompt(),
  },
  ShareModal: { label: "Share", close: () => ui.closeShare() },
  ImagePromptReviewModal: {
    label: "the image prompt",
    close: () => ui.closeImagePromptReview(),
  },
  RevisionInstructionModal: {
    label: "the revision form",
    close: () => ui.closeRevisionDialog(),
  },
  ImageTransferModal: {
    label: "the image transfer",
    close: () => ui.closeImageTransfer(),
  },
  ChatConnectModal: {
    label: "the ChatGPT connection",
    close: () => (ui.showChatConnect = false),
  },
  CampaignGeneratorModal: {
    label: "the generator",
    close: () => ui.closeGeneratorWorkflow(),
  },
  StatBlockImportModal: {
    label: "the stat block import",
    close: () => ui.closeStatBlockImport(),
  },
  IntentCreateModal: {
    label: "the create menu",
    close: () => ui.closeIntentCreateMenu(),
  },
  QuickStartModal: {
    label: "Quick Start",
    close: () => ui.closeQuickStartModal(),
  },
  PrepareHub: { label: "Prepare", close: () => ui.closePrepare() },
  UtilitiesList: { label: "Utilities", close: () => ui.closeUtilities() },
  PresentationTemplateManager: {
    label: "the sheet layouts",
    close: () => (ui.activePresentationManagerSchema = null),
  },
  PresentationTemplateEditor: {
    label: "the layout editor",
    close: () => (ui.presentationEditorState.open = false),
  },
  SilhouettePickerModal: {
    label: "the artwork picker",
    close: () => ui.closeSilhouettePicker(),
  },
  PortraitPickerModal: {
    label: "the portrait picker",
    close: () => ui.closePortraitPicker(),
  },
  GuestChatModal: {
    label: "the character chat",
    close: () => (guestChatUI.showChatModal = false),
  },
} satisfies Record<string, LazyDialog>;

export type LazyDialogName = keyof typeof LAZY_DIALOGS;

/**
 * Says that a dialog couldn't be downloaded. `close` matters as much as the
 * message: left open, the dialog would never load again, and would keep the
 * page behind it inert.
 */
export function reportDialogLoadFailure({ label, close }: LazyDialog): void {
  close();
  notificationStore.notify(
    `Couldn't open ${label}. Check your connection and try again. If Codex Cryptica was just updated, reload the page.`,
    "error",
    false,
    { label: "Reload", run: () => window.location.reload() },
  );
}
