/** @vitest-environment jsdom */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { helpStore } from "#lib/stores/help.svelte.js";
import { searchStore } from "#lib/stores/search.svelte.js";
import { guestChatUI } from "#lib/stores/ui/guest-chat-ui.svelte.js";
import { loreMergeStore } from "#lib/stores/ui/lore-merge.svelte.js";
import { modalUIStore as ui } from "#lib/stores/ui/modal-ui.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { reportPanelStore } from "#lib/stores/ui/report-panel.svelte.js";
import {
  LAZY_DIALOGS,
  reportDialogLoadFailure,
  type LazyDialogName,
} from "./lazy-dialogs";

const any = {} as any;
const entity = { id: "a", title: "A", type: "character" } as any;
const confirm = () =>
  notificationStore.confirm({ title: "Delete?", message: "Sure?" });

/** How each dialog opens, and the condition the provider shows it on. */
const states: Record<LazyDialogName, [() => unknown, () => unknown]> = {
  SearchModal: [() => (searchStore.isOpen = true), () => searchStore.isOpen],
  ChangelogModal: [
    () => (onboardingStore.showChangelog = true),
    () => onboardingStore.showChangelog,
  ],
  SettingsModal: [() => ui.openSettings(), () => ui.showSettings],
  ZenModeModal: [() => ui.openZenMode("a"), () => ui.showZenMode],
  TourOverlay: [
    () => (helpStore.activeTour = { id: "t", steps: [], currentStepIndex: 0 }),
    () => helpStore.activeTour,
  ],
  MobileCreateEntitySheet: [
    () => (ui.showMobileCreateSheet = true),
    () => ui.showMobileCreateSheet,
  ],
  LoreMergeModal: [
    () => void loreMergeStore.request(any, "A"),
    () => loreMergeStore.dialog.open,
  ],
  ConfirmationModal: [
    () => void confirm(),
    () => notificationStore.confirmationDialog.open,
  ],
  MergeNodesDialog: [
    () => (ui.mergeDialog = { open: true, sourceIds: ["a"] }),
    () => ui.mergeDialog.open,
  ],
  BulkLabelDialog: [
    () => ui.openBulkLabelDialog(["a"]),
    () => ui.bulkLabelDialog.open,
  ],
  DiceModal: [() => ui.openDiceModal("dice"), () => ui.showDiceModal],
  CanvasSelectionModal: [
    () => ui.openCanvasSelection(["a"]),
    () => ui.showCanvasSelector,
  ],
  ReportPanel: [
    () => (reportPanelStore.request = any),
    () => reportPanelStore.request,
  ],
  SoundBiteModal: [() => ui.openSoundBite("a"), () => ui.soundBite.show],
  RelatedEntityModal: [
    () => (ui.relatedEntityDialog = { open: true, sourceEntityId: "a" }),
    () => ui.relatedEntityDialog.open,
  ],
  ParentPickerModal: [
    () => ui.openParentPicker("a"),
    () => ui.parentPickerDialog.open,
  ],
  VaultSwitcherModal: [
    () => (ui.showVaultSwitcher = true),
    () => ui.showVaultSwitcher,
  ],
  VaultThemePromptModal: [
    () => ui.openVaultThemePrompt("v"),
    () => ui.vaultThemePrompt.open,
  ],
  ShareModal: [() => ui.openShare(), () => ui.showShare],
  ImagePromptReviewModal: [
    () => ui.openImagePromptReview({ kind: "entity", id: "a", title: "A" }, ""),
    () => ui.imagePromptReview.open,
  ],
  RevisionInstructionModal: [
    () => ui.openRevisionDialog("a"),
    () => ui.revisionDialog.open,
  ],
  ImageTransferModal: [
    () => ui.openImageTransfer("x"),
    () => ui.imageTransferDialog.open,
  ],
  ChatConnectModal: [
    () => (ui.showChatConnect = true),
    () => ui.showChatConnect,
  ],
  CampaignGeneratorModal: [
    () => (ui.generatorWorkflow = { ...ui.generatorWorkflow, open: true }),
    () => ui.generatorWorkflow.open,
  ],
  StatBlockImportModal: [
    () => (ui.statBlockImport = { open: true, entityId: "a" }),
    () => ui.statBlockImport.open,
  ],
  IntentCreateModal: [
    () => (ui.showIntentCreateMenu = true),
    () => ui.showIntentCreateMenu,
  ],
  QuickStartModal: [
    () => (ui.showQuickStartModal = true),
    () => ui.showQuickStartModal,
  ],
  PrepareHub: [() => ui.openPrepare(), () => ui.showPrepare],
  UtilitiesList: [() => (ui.showUtilities = true), () => ui.showUtilities],
  PresentationTemplateManager: [
    () => (ui.activePresentationManagerSchema = any),
    () => ui.activePresentationManagerSchema,
  ],
  PresentationTemplateEditor: [
    () =>
      (ui.presentationEditorState = {
        open: true,
        schema: any,
        template: null,
        duplicate: false,
      }),
    () => ui.presentationEditorState.open,
  ],
  SilhouettePickerModal: [
    () => ui.openSilhouettePicker(entity),
    () => ui.silhouettePickerState.open,
  ],
  PortraitPickerModal: [
    () => ui.openPortraitPicker(entity),
    () => ui.portraitPickerState.open,
  ],
  GuestChatModal: [
    () => (guestChatUI.showChatModal = true),
    () => guestChatUI.showChatModal,
  ],
};

describe("dialogs that can't be downloaded", () => {
  beforeEach(() => notificationStore.clearNotification());

  it.each(Object.keys(LAZY_DIALOGS) as LazyDialogName[])(
    "%s closes, so it can be tried again, and says so",
    (name) => {
      const [open, isOpen] = states[name];
      open();
      expect(isOpen()).toBeTruthy();
      reportDialogLoadFailure(LAZY_DIALOGS[name]);
      expect(isOpen()).toBeFalsy();
      expect(notificationStore.notification).toMatchObject({
        type: "error",
        message: expect.stringContaining(
          `Couldn't open ${LAZY_DIALOGS[name].label}. `,
        ),
        action: { label: "Reload" },
      });
    },
  );

  it("treats an unseen confirmation as a no", async () => {
    const answer = confirm();
    reportDialogLoadFailure(LAZY_DIALOGS.ConfirmationModal);
    expect(await answer).toBe(false);
  });

  it("keeps the current lore when the review was never seen", async () => {
    const lore = loreMergeStore.request(any, "A");
    reportDialogLoadFailure(LAZY_DIALOGS.LoreMergeModal);
    expect(await lore).toBeNull();
  });

  it("does not record a tour or changelog as seen", () => {
    const seen = vi.spyOn(onboardingStore, "markVersionAsSeen");
    helpStore.activeTour = { id: "never", steps: [], currentStepIndex: 0 };
    reportDialogLoadFailure(LAZY_DIALOGS.TourOverlay);
    onboardingStore.showChangelog = true;
    reportDialogLoadFailure(LAZY_DIALOGS.ChangelogModal);
    expect(helpStore.hasSeen("never")).toBe(false);
    expect(seen).not.toHaveBeenCalled();
  });
});
