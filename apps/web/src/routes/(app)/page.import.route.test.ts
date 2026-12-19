import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import RoutePage from "./+page.svelte";
import PendingImportFlow from "./PendingImportFlow.svelte";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { notificationStore } from "#lib/stores/ui/notification.svelte.js";
import { seoImportService } from "#lib/services/seo/import-handler.js";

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
    entities: {},
    isGuest: false,
    status: "idle",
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
const failed = { status: "failed", message: "disk full" } as const;

describe.each(["route", "import component"])(
  "pending import feedback — %s",
  (subject) => {
    function renderSubject() {
      return subject === "route"
        ? render(RoutePage)
        : render(PendingImportFlow, {
            onPickerOpenChange: vi.fn(),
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
      notificationStore.notification = null;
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
  },
);
