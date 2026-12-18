import { beforeEach, describe, expect, it, vi } from "vitest";
import type { GeneratedDraft } from "generator-engine/campaign-generator-types";

const compileAdventureForExportMock = vi.fn();
const exportAdventurePackageFileMock = vi.fn();
const saveApprovedJsonMock = vi.fn();
const stageReadyStartMock = vi.fn();
const clearPendingMock = vi.fn();
const clearIfOwnedPendingMock = vi.fn(() => true);
const configureAdventureRepositoryMock = vi.fn();

vi.mock("#lib/services/adventure/compiled-adventure-package.js", () => ({
  compileAdventureForExport: compileAdventureForExportMock,
  exportAdventurePackageFile: exportAdventurePackageFileMock,
}));

vi.mock("#lib/services/adventure/adventure-package-storage.js", () => ({
  adventurePackageRepository: {
    saveApprovedJson: saveApprovedJsonMock,
  },
}));

vi.mock("#lib/services/adventure/pending-adventure-package.js", () => ({
  pendingAdventurePackageService: {
    stageReadyStart: stageReadyStartMock,
    clear: clearPendingMock,
    clearIfOwned: clearIfOwnedPendingMock,
  },
}));

vi.mock("#lib/services/adventure/configure-adventure-repository.js", () => ({
  configureAdventureRepository: configureAdventureRepositoryMock,
}));

function makeDraft(): GeneratedDraft {
  return {
    title: "Hollow Lighthouse",
    summary: "Fog settles over the broken beacon.",
    content: "### Initial Situation\n- Lantern fails.",
    lore: "### Hidden Truth\n- The keeper sold the prism.",
    labels: ["adventure", "one-shot"],
    type: "note",
    kind: "adventure",
    sourceGeneratorId: "adventure",
    existingTitles: [],
    newEntities: [],
  } as unknown as GeneratedDraft;
}

describe("saveAndPlayCampaignAdventureModule", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    compileAdventureForExportMock.mockResolvedValue({
      ok: true,
      package: { id: "hollow-lighthouse", title: "Hollow Lighthouse" },
      hash: "a".repeat(64),
      canonicalJson: "{}",
      preflight: { status: "valid", findings: [] },
      warnings: [],
    });
    saveApprovedJsonMock.mockResolvedValue({
      package: { id: "hollow-lighthouse", title: "Hollow Lighthouse" },
      hash: "a".repeat(64),
      status: "created",
    });
    stageReadyStartMock.mockReturnValue({ ok: true });
  });

  it("saves, stages readyHash, navigates, and closes on matching active Vault", async () => {
    const { saveAndPlayCampaignAdventureModule } =
      await import("./campaign-adventure-package.js");
    const navigateToAdventure = vi.fn(async () => {});
    const closeModal = vi.fn();

    await saveAndPlayCampaignAdventureModule({
      draft: makeDraft(),
      vaultStore: {
        activeVaultId: "vault-a",
        isGuest: false,
        getSpecificVaultHandle: vi.fn(),
      },
      navigateToAdventure,
      closeModal,
    });

    expect(saveApprovedJsonMock).toHaveBeenCalledWith(
      "vault-a",
      expect.objectContaining({ id: "hollow-lighthouse" }),
    );
    expect(stageReadyStartMock).toHaveBeenCalledWith(
      expect.objectContaining({ id: "hollow-lighthouse" }),
      "a".repeat(64),
      "vault-a",
      "campaign-modal",
      expect.any(String),
    );
    expect(navigateToAdventure).toHaveBeenCalledTimes(1);
    expect(closeModal).toHaveBeenCalledTimes(1);
  });

  it("clears owned staged package if navigateToAdventure rejects and skips staging if stale", async () => {
    const { saveAndPlayCampaignAdventureModule } =
      await import("./campaign-adventure-package.js");
    const navigateToAdventure = vi.fn(async () => {
      throw new Error("Navigation failed");
    });
    const closeModal = vi.fn();

    await expect(
      saveAndPlayCampaignAdventureModule({
        draft: makeDraft(),
        vaultStore: {
          activeVaultId: "vault-a",
          isGuest: false,
          getSpecificVaultHandle: vi.fn(),
        },
        navigateToAdventure,
        closeModal,
      }),
    ).rejects.toThrow("Navigation failed");

    const stagedToken = stageReadyStartMock.mock.calls[0]![4];
    expect(clearIfOwnedPendingMock).toHaveBeenCalledWith(stagedToken);
    expect(closeModal).not.toHaveBeenCalled();

    vi.clearAllMocks();
    stageReadyStartMock.mockReturnValue({ ok: true });
    let stale = false;
    saveApprovedJsonMock.mockImplementationOnce(async () => {
      stale = true;
      return {
        package: { id: "hollow-lighthouse", title: "Hollow Lighthouse" },
        hash: "a".repeat(64),
        status: "created",
      };
    });
    await saveAndPlayCampaignAdventureModule({
      draft: makeDraft(),
      vaultStore: {
        activeVaultId: "vault-a",
        isGuest: false,
        getSpecificVaultHandle: vi.fn(),
      },
      isStale: () => stale,
      navigateToAdventure: vi.fn(async () => {}),
      closeModal,
    });
    expect(stageReadyStartMock).not.toHaveBeenCalled();
  });

  it("aborts without staging or navigating if active Vault switches mid-flight", async () => {
    const { saveAndPlayCampaignAdventureModule } =
      await import("./campaign-adventure-package.js");
    const vaultStore = {
      activeVaultId: "vault-a" as string | null,
      isGuest: false,
      getSpecificVaultHandle: vi.fn(),
    };
    saveApprovedJsonMock.mockImplementation(async () => {
      vaultStore.activeVaultId = "vault-b";
      return {
        package: { id: "hollow-lighthouse", title: "Hollow Lighthouse" },
        hash: "a".repeat(64),
        status: "created",
      };
    });
    const navigateToAdventure = vi.fn(async () => {});
    const closeModal = vi.fn();

    await expect(
      saveAndPlayCampaignAdventureModule({
        draft: makeDraft(),
        vaultStore,
        navigateToAdventure,
        closeModal,
      }),
    ).rejects.toThrow("active Vault changed");

    expect(stageReadyStartMock).not.toHaveBeenCalled();
    expect(navigateToAdventure).not.toHaveBeenCalled();
    expect(closeModal).not.toHaveBeenCalled();
  });
});
