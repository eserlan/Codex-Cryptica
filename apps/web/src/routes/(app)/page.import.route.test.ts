import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { generateOneShotLocal } from "generator-engine/public-one-shot";
import RoutePage from "./+page.svelte";
import PendingImportFlow from "./PendingImportFlow.svelte";
import { vault } from "#lib/stores/vault.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { seoImportService } from "#lib/services/seo/import-handler.js";
import { ImportHandoff } from "#lib/services/seo/import-handoff.js";
import { executeClaimedPendingAdventureTask } from "#lib/services/seo/pending-adventure-execution.js";
import { PendingImportClaimCoordinator } from "#lib/services/seo/pending-import-claim.js";
import {
  createPendingAdventureEnvelope,
  readPendingAdventureChoices,
  writePendingAdventureChoices,
} from "#lib/services/seo/pending-adventure-handoff.js";

vi.mock("$app/state", () => ({
  page: { url: new URL("http://localhost/"), params: {} },
}));
vi.mock("$app/environment", () => ({ browser: true, building: false }));
vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isInitialized: true,
    activeVaultId: "v1",
    selectedEntityId: null,
    entities: {} as Record<string, any>,
    isGuest: false,
    status: "idle",
    createEntity: vi.fn(),
    updateEntity: vi.fn(),
    addConnection: vi.fn(),
    bulkDelete: vi.fn(),
    deleteInVault: vi.fn(),
  },
}));
vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: { mainViewMode: "graph", focusedEntityId: null },
}));
vi.mock("#lib/stores/ui/navigation.js", () => ({ focusEntity: vi.fn() }));
vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    resolveJargon: (k: string) => k,
    activeTheme: {
      tokens: {
        background: "#000000",
        primary: "#ffffff",
        surface: "#111111",
      },
    },
  },
}));
vi.mock("#lib/services/seo/import-handler.js", () => ({
  seoImportService: {
    checkAndHandlePendingImport: vi.fn(),
    discardPendingImport: vi.fn(),
    executeClaimedPendingAdventure: vi.fn(),
  },
}));
vi.mock("#lib/services/demo.js", () => ({
  demoService: { startDemo: vi.fn() },
}));
vi.mock("#lib/config/index.js", () => ({
  VERSION: "0.0.0-test",
  SCHEMA_ORG: {},
  DISCORD_URL: "https://discord.gg/5UUMCChF2u",
  REDDIT_URL: "https://www.reddit.com/r/codexcryptica/",
  GITHUB_URL: "https://github.com/eserlan/Codex-Cryptica",
  PATREON_URL: "https://patreon.com/EspenE",
}));

// Stub out the lazily-imported heavy components so dynamic imports resolve instantly
vi.mock("../../lib/components/GraphView.svelte", async () => ({
  default: (await import("./__tests__/GraphViewStub.svelte")).default,
}));
vi.mock("../../lib/components/world/FrontPage.svelte", async () => ({
  default: (await import("./__tests__/FrontPageStub.svelte")).default,
}));
vi.mock("#lib/components/world/FrontPage.svelte", async () => ({
  default: (await import("./__tests__/FrontPageStub.svelte")).default,
}));
vi.mock("../../lib/components/EntityDetailPanel.svelte", async () => ({
  default: (await import("./__tests__/EntityDetailPanelStub.svelte")).default,
}));
vi.mock("../../lib/components/entity/EmbeddedEntityView.svelte", async () => ({
  default: (await import("./__tests__/EmbeddedEntityViewStub.svelte")).default,
}));
vi.mock("../../lib/components/guest/GuestChatPanel.svelte", async () => ({
  default: (await import("./__tests__/EmbeddedEntityViewStub.svelte")).default, // reusing a stub
}));

const check = vi.mocked(seoImportService.checkAndHandlePendingImport);
const discard = vi.mocked(seoImportService.discardPendingImport);
const executeAdventure = vi.mocked(
  seoImportService.executeClaimedPendingAdventure,
);
const failed = { status: "failed", message: "disk full" } as const;

describe.each(["route", "import component"])(
  "pending import feedback — %s",
  (subject) => {
    function renderSubject(onPickerOpenChange = vi.fn()) {
      return subject === "route"
        ? render(RoutePage)
        : render(PendingImportFlow, {
            onPickerOpenChange,
            onWelcomeShown: vi.fn(),
          });
    }
    beforeAll(() => {
      if (!Element.prototype.animate) {
        Element.prototype.animate = vi.fn().mockReturnValue({
          finished: Promise.resolve(),
          cancel: vi.fn(),
        }) as any;
      }
    });

    beforeEach(() => {
      check.mockReset();
      discard.mockReset();
      executeAdventure.mockReset();
      localStorage.clear();
      for (const key of Object.keys(vault.entities)) {
        delete vault.entities[key];
      }
      vault.activeVaultId = "v1";
      vault.selectedEntityId = null;
      vi.mocked(vault.createEntity).mockReset();
      vi.mocked(vault.updateEntity).mockReset();
      vi.mocked(vault.addConnection).mockReset();
      vi.mocked(vault.bulkDelete).mockReset();
      vi.mocked(vault.deleteInVault).mockReset();
      notificationStore.notification = null;
      onboardingStore.publicImportHandoff = null;
      onboardingStore.dismissedWorldPage = false;
      onboardingStore.dismissedLandingPage = false;
      onboardingStore.skipWelcomeScreen = false;
    });

    it("toasts a single imported draft by title and dismisses the landing page", async () => {
      check.mockResolvedValue({
        status: "imported",
        rootId: "e1",
        count: 1,
        vaultName: "Default Vault",
        rootTitle: "Mira",
      });
      renderSubject();

      await waitFor(() =>
        expect(notificationStore.notification?.message).toBe(
          'Added "Mira" to Default Vault',
        ),
      );
      expect(onboardingStore.dismissedLandingPage).toBe(true);
      expect(onboardingStore.dismissedWorldPage).toBe(true);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("toasts the entry count for a batch import", async () => {
      check.mockResolvedValue({
        status: "imported",
        rootId: "e1",
        count: 4,
        vaultName: "Default Vault",
        rootTitle: "Crawl",
      });
      renderSubject();

      await waitFor(() =>
        expect(notificationStore.notification?.message).toBe(
          "Added 4 entries to Default Vault",
        ),
      );
    });

    it("shows an error toast and no notice for an unreadable draft", async () => {
      check.mockResolvedValue({ status: "invalid" });
      renderSubject();

      await waitFor(() =>
        expect(notificationStore.notification).toMatchObject({
          type: "error",
          message: expect.stringContaining("couldn't be read"),
        }),
      );
      expect(screen.queryByRole("alert")).toBeNull();
      expect(onboardingStore.dismissedLandingPage).toBe(false);
    });

    it("shows the failure notice, and Retry success clears it", async () => {
      check.mockResolvedValueOnce(failed);
      renderSubject();
      await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());

      check.mockResolvedValueOnce({
        status: "imported",
        rootId: "e1",
        count: 1,
        vaultName: "Default Vault",
        rootTitle: "Mira",
      });
      await fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      expect(notificationStore.notification?.message).toContain("Mira");
    });

    it("keeps the notice when Retry fails again", async () => {
      check.mockResolvedValue(failed);
      renderSubject();
      await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());

      await fireEvent.click(screen.getByRole("button", { name: "Retry" }));

      await waitFor(() => expect(check).toHaveBeenCalledTimes(2));
      expect(screen.getByRole("alert")).toBeTruthy();
    });

    it("Discard removes the draft and hides the notice", async () => {
      check.mockResolvedValue(failed);
      renderSubject();
      await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());

      await fireEvent.click(screen.getByRole("button", { name: "Discard" }));

      expect(discard).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("shows distinct error text in the notice for storage failures", async () => {
      check.mockResolvedValue({
        status: "failed",
        failureKind: "quota_exceeded",
        message: "Browser storage is full. Free up space and retry.",
      });
      renderSubject();

      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toContain(
          "Browser storage is full.",
        ),
      );
    });

    it("opens vault picker on needs_vault_selection, imports into chosen vault, and handles cancel cleanly", async () => {
      check.mockResolvedValueOnce({
        status: "needs_vault_selection",
        vaults: [
          { id: "v1", name: "Default Vault", entityCount: 2 },
          { id: "v2", name: "Dark Sun", entityCount: 5 },
        ],
        draftSummary: { count: 1, rootTitle: "Kaelen" },
      });

      renderSubject();

      const dialog = await screen.findByRole("dialog");
      expect(dialog.textContent).toContain("Choose a vault");
      expect(dialog.textContent).toContain("Dark Sun");
      expect(onboardingStore.publicImportHandoff).toBe("pending");

      // Cancel preserves draft, surfaces deferred notice, and moves focus onto "Choose vault"
      await fireEvent.click(screen.getByRole("button", { name: "Cancel" }));
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(discard).not.toHaveBeenCalled();
      expect(onboardingStore.publicImportHandoff).toBe("pending");
      const chooseVaultBtn = screen.getByRole("button", {
        name: "Choose vault",
      });
      expect(screen.getByRole("alert").textContent).toContain(
        "Choose a vault to finish adding it",
      );
      await waitFor(() => expect(document.activeElement).toBe(chooseVaultBtn));

      // Reopen via "Choose vault" and test Escape focus recovery even though opener unmounts
      check.mockResolvedValueOnce({
        status: "needs_vault_selection",
        vaults: [
          { id: "v1", name: "Default Vault", entityCount: 2 },
          { id: "v2", name: "Dark Sun", entityCount: 5 },
        ],
        draftSummary: { count: 1, rootTitle: "Kaelen" },
      });
      await fireEvent.click(chooseVaultBtn);
      await screen.findByRole("dialog");
      await fireEvent.keyDown(window, { key: "Escape" });
      expect(screen.queryByRole("dialog")).toBeNull();
      const reopenedChooseBtn = screen.getByRole("button", {
        name: "Choose vault",
      });
      await waitFor(() =>
        expect(document.activeElement).toBe(reopenedChooseBtn),
      );

      // Reopen via "Choose vault", hit a transient picker error, then succeed on Dark Sun
      check.mockResolvedValueOnce({
        status: "needs_vault_selection",
        vaults: [
          { id: "v1", name: "Default Vault", entityCount: 2 },
          { id: "v2", name: "Dark Sun", entityCount: 5 },
        ],
        draftSummary: { count: 1, rootTitle: "Kaelen" },
      });
      await fireEvent.click(reopenedChooseBtn);
      await screen.findByRole("dialog");

      await fireEvent.click(screen.getByRole("radio", { name: /Dark Sun/i }));
      check.mockResolvedValueOnce({
        status: "failed",
        failureKind: "quota_exceeded",
        message: "Browser storage is full.",
      });
      await fireEvent.click(
        screen.getByRole("button", { name: "Add to vault" }),
      );
      await waitFor(() =>
        expect(screen.getByRole("alert").textContent).toContain(
          "Browser storage is full.",
        ),
      );
      expect(screen.getByRole("dialog")).toBeTruthy();

      check.mockResolvedValueOnce({
        status: "imported",
        rootId: "e-kaelen",
        count: 1,
        vaultName: "Dark Sun",
        rootTitle: "Kaelen",
        sourceGeneratorType: "npc",
        isFirstRunVault: false,
      });
      await fireEvent.click(
        screen.getByRole("button", { name: "Add to vault" }),
      );

      await waitFor(() =>
        expect(check).toHaveBeenLastCalledWith({
          targetVaultId: "v2",
          isRetry: true,
        }),
      );
      await waitFor(() =>
        expect(notificationStore.notification?.message).toBe(
          'Added "Kaelen" to Dark Sun',
        ),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("dismisses stale notice/picker when another tab consumes __codex_pending_import", async () => {
      check.mockResolvedValueOnce(failed);
      renderSubject();
      await waitFor(() => expect(screen.getByRole("alert")).toBeTruthy());

      await fireEvent(
        window,
        new StorageEvent("storage", {
          key: "__codex_pending_import",
          newValue: null,
        }),
      );

      expect(screen.queryByRole("alert")).toBeNull();
    });

    it("lazily opens PendingAdventureImportModal on needs_adventure_confirmation, handles Keep for later -> Review & import, Discard, and Import completion", async () => {
      const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const envelope = createPendingAdventureEnvelope({
        packageId: "route-adv-pkg-1",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: adventure as unknown as Record<string, unknown>,
      });
      const confirmation = {
        status: "needs_adventure_confirmation" as const,
        envelope,
        vaults: [
          { id: "v1", name: "Default Vault" },
          { id: "v2", name: "Second World" },
        ],
        activeVaultId: "v1",
        activeVaultName: "Default Vault",
        fingerprint: "f".repeat(64),
      };
      writePendingAdventureChoices("route-adv-pkg-1", {
        targetVaultId: "v2",
        gmOnly: false,
      });
      check.mockResolvedValueOnce(confirmation);
      const onPickerOpenChange = vi.fn();

      renderSubject(onPickerOpenChange);

      const dialog = await screen.findByRole("dialog", undefined, {
        timeout: 4000,
      });
      expect(dialog.textContent).toContain("Import adventure");
      expect(onboardingStore.publicImportHandoff).toBe("pending");
      if (subject === "import component") {
        expect(onPickerOpenChange).toHaveBeenCalledWith(true);
      }

      await waitFor(() =>
        expect(screen.getByTestId("one-shot-preview-summary")).toBeTruthy(),
      );

      // Switch target vault to v2 before deferring
      check.mockResolvedValueOnce({
        ...confirmation,
        activeVaultId: "v2",
        activeVaultName: "Second World",
      });
      await fireEvent.change(
        screen.getByTestId("pending-adventure-vault-select"),
        { target: { value: "v2" } },
      );
      await waitFor(() =>
        expect(check).toHaveBeenLastCalledWith({
          targetVaultId: "v2",
          isRetry: true,
        }),
      );

      // Keep for later preserves choices (including v2) and focuses "Review & import"
      await fireEvent.click(
        screen.getByRole("button", { name: /^Keep for later$/i }),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(discard).not.toHaveBeenCalled();
      expect(onboardingStore.publicImportHandoff).toBe("pending");
      const reviewBtn = screen.getByRole("button", {
        name: "Review & import",
      });
      await waitFor(() => expect(document.activeElement).toBe(reviewBtn));

      // Reopen via "Review & import" restores targetVaultId from choices
      check.mockResolvedValueOnce({
        ...confirmation,
        activeVaultId: "v2",
        activeVaultName: "Second World",
      });
      await fireEvent.click(reviewBtn);
      await waitFor(() =>
        expect(check).toHaveBeenLastCalledWith({
          targetVaultId: "v2",
          isRetry: true,
        }),
      );
      await screen.findByRole("dialog");

      // Execute Import adventure -> shows OneShotSaveCompletion, survives cross-tab clear, then closes
      executeAdventure.mockResolvedValueOnce({
        status: "ok",
        value: {
          rootEntityId: "adv-root-99",
          rootTitle: adventure.title,
          adventureLabel: "adventure:test-one-shot",
          packageId: "route-adv-pkg-1",
          packageHash: "h1",
          createdCount: 14,
          reusedCount: 0,
          edgesCreated: 27,
          edgesSkipped: 0,
          hiddenCount: 8,
          warnings: [],
          reusedEntityIds: [],
          createdEntityIds: ["adv-root-99"],
        },
        vaultName: "Second World",
        isFirstRunVault: false,
      });

      await waitFor(() =>
        expect(
          (
            screen.getByRole("button", {
              name: /^Import adventure$/i,
            }) as HTMLButtonElement
          ).disabled,
        ).toBe(false),
      );
      await fireEvent.click(
        screen.getByRole("button", { name: /^Import adventure$/i }),
      );

      await waitFor(() => expect(executeAdventure).toHaveBeenCalledOnce());
      expect(executeAdventure).toHaveBeenCalledWith(
        confirmation.fingerprint,
        "route-adv-pkg-1",
        expect.any(Function),
      );
      expect(readPendingAdventureChoices("route-adv-pkg-1")).toMatchObject({
        targetVaultId: "v2",
        gmOnly: false,
      });
      expect(
        await screen.findByTestId("one-shot-save-completion"),
      ).toBeTruthy();

      // Cross-tab clear event must NOT dismiss an already-completed summary
      await fireEvent(
        window,
        new StorageEvent("storage", {
          key: "__codex_pending_import",
          newValue: null,
        }),
      );
      expect(screen.getByTestId("one-shot-save-completion")).toBeTruthy();
      // Theme and welcome prompts wait on this until the summary is closed.
      expect(onboardingStore.publicImportHandoff).toBe("pending");

      await fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));
      expect(onboardingStore.publicImportHandoff).toBeNull();
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("dismisses pre-completion PendingAdventureImportModal on cross-tab clear and supports Discard", async () => {
      const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const envelope = createPendingAdventureEnvelope({
        packageId: "route-adv-pkg-2",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: adventure as unknown as Record<string, unknown>,
      });
      const confirmation = {
        status: "needs_adventure_confirmation" as const,
        envelope,
        vaults: [{ id: "v1", name: "Default Vault" }],
        activeVaultId: "v1",
        activeVaultName: "Default Vault",
        fingerprint: "a".repeat(64),
      };

      check.mockResolvedValueOnce(confirmation);
      discard.mockReturnValue({ ok: true });
      const first = renderSubject();
      await screen.findByRole("dialog", undefined, { timeout: 4000 });

      await fireEvent(
        window,
        new StorageEvent("storage", {
          key: "__codex_pending_import",
          newValue: null,
        }),
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      first.unmount();

      check.mockResolvedValueOnce(confirmation);
      renderSubject();
      await screen.findByRole("dialog", undefined, { timeout: 4000 });
      await fireEvent.click(screen.getByRole("button", { name: /^Discard$/i }));
      expect(discard).toHaveBeenCalledTimes(1);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("passes captured identity to discardPendingImport, clears stale UI on mismatch, and restores focus to a persistent control", async () => {
      const adventureA = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const adventureB = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      adventureB.title = "Newer Adventure B";
      const envelopeA = createPendingAdventureEnvelope({
        packageId: "route-adv-stale-a",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: adventureA as unknown as Record<string, unknown>,
      });
      const envelopeB = createPendingAdventureEnvelope({
        packageId: "route-adv-stale-b",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: adventureB as unknown as Record<string, unknown>,
      });
      const confirmationA = {
        status: "needs_adventure_confirmation" as const,
        envelope: envelopeA,
        vaults: [{ id: "v1", name: "Default Vault" }],
        activeVaultId: "v1",
        activeVaultName: "Default Vault",
        fingerprint: "1".repeat(64),
      };
      const confirmationB = {
        status: "needs_adventure_confirmation" as const,
        envelope: envelopeB,
        vaults: [{ id: "v1", name: "Default Vault" }],
        activeVaultId: "v1",
        activeVaultName: "Default Vault",
        fingerprint: "2".repeat(64),
      };
      const rawB = JSON.stringify(envelopeB);
      localStorage.setItem("__codex_pending_import", rawB);
      writePendingAdventureChoices("route-adv-stale-b", {
        noteTitle: "Keep B",
      });

      const persistentMain = document.createElement("main");
      persistentMain.setAttribute("tabindex", "-1");
      document.body.appendChild(persistentMain);

      try {
        check.mockResolvedValueOnce(confirmationA);
        renderSubject();
        await screen.findByRole("dialog", undefined, { timeout: 4000 });

        // Defer to notice -> unmounts modal and focuses "Review & import"
        await fireEvent.click(
          screen.getByRole("button", { name: /^Keep for later$/i }),
        );
        const reviewBtn = screen.getByRole("button", {
          name: "Review & import",
        });
        await waitFor(() => expect(document.activeElement).toBe(reviewBtn));

        // Reopen from notice (trigger button unmounts when modal opens)
        check.mockResolvedValueOnce(confirmationA);
        await fireEvent.click(reviewBtn);
        await screen.findByRole("dialog");

        // Tab B replaced payload A -> discard returns stale, leaves B & its choices intact, and opens B
        discard.mockReturnValueOnce({
          ok: false,
          failureKind: "unknown",
          stale: true,
          message:
            "This staged adventure was discarded or replaced in another tab.",
        });
        check.mockResolvedValueOnce(confirmationB);
        await fireEvent.click(
          screen.getByRole("button", { name: /^Discard$/i }),
        );

        expect(discard).toHaveBeenCalledWith({
          fingerprint: confirmationA.fingerprint,
          choicesPackageId: envelopeA.packageId,
        });
        expect(localStorage.getItem("__codex_pending_import")).toBe(rawB);
        expect(readPendingAdventureChoices("route-adv-stale-b")).toEqual({
          noteTitle: "Keep B",
        });
        await waitFor(() =>
          expect(screen.getByRole("dialog").textContent).toContain(
            "Newer Adventure B",
          ),
        );

        // Discarding B now closes modal and restores focus to persistent <main>, never document.body
        localStorage.removeItem("__codex_pending_import");
        discard.mockReturnValueOnce({ ok: true });
        await fireEvent.click(
          screen.getByRole("button", { name: /^Discard$/i }),
        );
        expect(discard).toHaveBeenLastCalledWith({
          fingerprint: confirmationB.fingerprint,
          choicesPackageId: envelopeB.packageId,
        });
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(() =>
          expect(document.activeElement).toBe(persistentMain),
        );
      } finally {
        persistentMain.remove();
      }
    });

    it("restores focus to a persistent control when closing completed adventure modal opened from deferred notice", async () => {
      const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const envelope = createPendingAdventureEnvelope({
        packageId: "route-adv-focus-close",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: adventure as unknown as Record<string, unknown>,
      });
      const confirmation = {
        status: "needs_adventure_confirmation" as const,
        envelope,
        vaults: [{ id: "v1", name: "Default Vault" }],
        activeVaultId: "v1",
        activeVaultName: "Default Vault",
        fingerprint: "3".repeat(64),
      };
      const persistentMain = document.createElement("main");
      persistentMain.setAttribute("tabindex", "-1");
      document.body.appendChild(persistentMain);

      try {
        check.mockResolvedValueOnce(confirmation);
        renderSubject();
        await screen.findByRole("dialog", undefined, { timeout: 4000 });
        await fireEvent.click(
          screen.getByRole("button", { name: /^Keep for later$/i }),
        );
        const reviewBtn = screen.getByRole("button", {
          name: "Review & import",
        });
        await waitFor(() => expect(document.activeElement).toBe(reviewBtn));

        check.mockResolvedValueOnce(confirmation);
        await fireEvent.click(reviewBtn);
        await screen.findByRole("dialog");

        executeAdventure.mockResolvedValueOnce({
          status: "ok",
          value: {
            rootEntityId: "adv-root-focus",
            rootTitle: adventure.title,
            adventureLabel: "adventure:focus-test",
            packageId: "route-adv-focus-close",
            packageHash: "h1",
            createdCount: 5,
            reusedCount: 0,
            edgesCreated: 4,
            edgesSkipped: 0,
            hiddenCount: 2,
            warnings: [],
            reusedEntityIds: [],
            createdEntityIds: ["adv-root-focus"],
          },
          vaultName: "Default Vault",
          isFirstRunVault: false,
        });

        await waitFor(() =>
          expect(
            (
              screen.getByRole("button", {
                name: /^Import adventure$/i,
              }) as HTMLButtonElement
            ).disabled,
          ).toBe(false),
        );
        await fireEvent.click(
          screen.getByRole("button", { name: /^Import adventure$/i }),
        );
        await screen.findByTestId("one-shot-save-completion");

        await fireEvent.click(screen.getByRole("button", { name: /^Close$/i }));
        await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
        await waitFor(() =>
          expect(document.activeElement).toBe(persistentMain),
        );
      } finally {
        persistentMain.remove();
      }
    });

    it.each(["while saving", "on the saved screen"])(
      "releases the first-run prompts when the page is left %s",
      async (moment) => {
        const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
        check.mockResolvedValueOnce({
          status: "needs_adventure_confirmation" as const,
          envelope: createPendingAdventureEnvelope({
            packageId: "route-adv-leave",
            sourceGeneratorType: "one-shot-adventure-generator",
            adventureKind: "one-shot",
            data: adventure as unknown as Record<string, unknown>,
          }),
          vaults: [{ id: "v1", name: "Default Vault" }],
          activeVaultId: "v1",
          activeVaultName: "Default Vault",
          fingerprint: "4".repeat(64),
        });
        let finishSave!: (result: unknown) => void;
        executeAdventure.mockReturnValueOnce(
          new Promise((resolve) => (finishSave = resolve)),
        );
        const saved = {
          status: "ok",
          value: {
            rootEntityId: "adv-root-leave",
            rootTitle: adventure.title,
            adventureLabel: "adventure:leave-test",
            packageId: "route-adv-leave",
            packageHash: "h1",
            createdCount: 5,
            reusedCount: 0,
            edgesCreated: 4,
            edgesSkipped: 0,
            hiddenCount: 2,
            warnings: [],
            reusedEntityIds: [],
            createdEntityIds: ["adv-root-leave"],
          },
          vaultName: "Default Vault",
          isFirstRunVault: false,
        };

        const { unmount } = renderSubject();
        await screen.findByRole("dialog", undefined, { timeout: 4000 });
        const button = await screen.findByRole("button", {
          name: /^Import adventure$/i,
        });
        await waitFor(() =>
          expect((button as HTMLButtonElement).disabled).toBe(false),
        );
        await fireEvent.click(button);
        await waitFor(() => expect(executeAdventure).toHaveBeenCalledOnce());
        expect(onboardingStore.publicImportHandoff).toBe("pending");

        if (moment === "on the saved screen") {
          finishSave(saved);
          await screen.findByTestId("one-shot-save-completion");
          expect(onboardingStore.publicImportHandoff).toBe("pending");
          unmount();
        } else {
          unmount();
          finishSave(saved);
          await waitFor(() =>
            expect(notificationStore.notification?.message).toContain(
              adventure.title,
            ),
          );
        }
        expect(onboardingStore.publicImportHandoff).toBeNull();
      },
    );

    it("aborts, rolls back written entities, and never reports success when another tab discards mid-materialisation", async () => {
      const adventure = generateOneShotLocal({ durationHours: 3 }).oneShot!;
      const envelope = createPendingAdventureEnvelope({
        packageId: "route-adv-discard-race",
        sourceGeneratorType: "one-shot-adventure-generator",
        adventureKind: "one-shot",
        data: adventure as unknown as Record<string, unknown>,
      });
      const raw = JSON.stringify(envelope);
      localStorage.setItem("__codex_pending_import", raw);

      const bytes = new TextEncoder().encode(raw);
      const digest = await globalThis.crypto.subtle.digest("SHA-256", bytes);
      const fp = Array.from(new Uint8Array(digest), (b) =>
        b.toString(16).padStart(2, "0"),
      ).join("");

      const confirmation = {
        status: "needs_adventure_confirmation" as const,
        envelope,
        vaults: [{ id: "v1", name: "Default Vault" }],
        activeVaultId: "v1",
        activeVaultName: "Default Vault",
        fingerprint: fp,
      };
      check.mockResolvedValueOnce(confirmation);

      const storageApi = {
        getItem: (k: string) => localStorage.getItem(k),
        setItem: (k: string, v: string) => localStorage.setItem(k, v),
        removeItem: (k: string) => localStorage.removeItem(k),
      };
      const tabAClaims = new PendingImportClaimCoordinator(() => storageApi, {
        tabId: "tab-a",
      });
      const tabBClaims = new PendingImportClaimCoordinator(() => storageApi, {
        tabId: "tab-b",
      });
      const tabBHandoff = new ImportHandoff(
        storageApi,
        tabBClaims,
        window,
        document,
      );
      const tabAHandoff = new ImportHandoff(
        storageApi,
        tabAClaims,
        window,
        document,
      );

      let seq = 0;
      vi.mocked(vault.createEntity).mockImplementation(
        async (type: any, title: string, data: any) => {
          const id = `race-ent-${++seq}`;
          vault.entities[id] = {
            id,
            type,
            title,
            labels: data?.labels ?? [],
            connections: [],
          };
          if (seq === 2) {
            tabBHandoff.discardPendingImport();
            window.dispatchEvent(
              new StorageEvent("storage", {
                key: "__codex_pending_import",
                newValue: null,
              }),
            );
          }
          return id;
        },
      );
      vi.mocked(vault.updateEntity).mockResolvedValue(true as never);
      vi.mocked(vault.addConnection).mockResolvedValue(true as never);
      vi.mocked(vault.bulkDelete).mockImplementation(async (ids: string[]) => {
        for (const id of ids) delete vault.entities[id];
        return { failedIds: [], cancelledIds: [] };
      });
      vi.mocked(vault.deleteInVault).mockImplementation(
        async (_vaultId: string, ids: string[]) => {
          for (const id of ids) delete vault.entities[id];
          return { failedIds: [], cancelledIds: [] };
        },
      );

      executeAdventure.mockImplementation((fingerprint, pkgId, run) =>
        executeClaimedPendingAdventureTask(
          {
            storage: storageApi,
            claims: tabAClaims,
            handoff: tabAHandoff,
            stagedRawPayloads: new Map([[fp, raw]]),
            now: () => Date.now(),
            isFirstRunVault: () => Object.keys(vault.entities).length === 0,
            resolveVaultName: () => "Default Vault",
          },
          fingerprint,
          pkgId,
          run,
        ),
      );

      renderSubject();
      await screen.findByRole("dialog", undefined, { timeout: 4000 });
      await waitFor(() =>
        expect(
          (
            screen.getByRole("button", {
              name: /^Import adventure$/i,
            }) as HTMLButtonElement
          ).disabled,
        ).toBe(false),
      );

      await fireEvent.click(
        screen.getByRole("button", { name: /^Import adventure$/i }),
      );

      await waitFor(() => expect(executeAdventure).toHaveBeenCalledOnce());
      await waitFor(() =>
        expect(notificationStore.notification?.type).toBe("error"),
      );
      expect(Object.keys(vault.entities)).toHaveLength(0);
      expect(screen.queryByTestId("one-shot-save-completion")).toBeNull();
      expect(notificationStore.notification?.message).not.toMatch(/^Saved /);
      expect(localStorage.getItem("__codex_pending_import")).toBeNull();
    });
  },
);
