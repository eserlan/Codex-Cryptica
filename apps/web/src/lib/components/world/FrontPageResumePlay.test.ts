import { describe, it, expect, vi, beforeEach } from "vitest";
import { render, fireEvent, waitFor } from "@testing-library/svelte";

const mocks = vi.hoisted(() => ({
  vault: {
    activeVaultId: "vault-1" as string | null,
    isInitialized: true,
    isGuest: false,
  },
  discoveryPolicyStore: {
    aiDisabled: false,
  },
  soloSessionStore: {
    isActive: false,
    resume: vi.fn(),
  },
  sessionJournalStore: {
    controlState: "start" as "start" | "resume" | "open",
    open: vi.fn(),
  },
  quickNoteStore: {
    openJournal: vi.fn(),
  },
  listAdventures: vi.fn(),
  configureAdventureRepository: vi.fn(),
}));

vi.mock("#lib/utils/base-path.js", () => ({
  basePath: () => "",
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: mocks.vault,
}));

vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: mocks.discoveryPolicyStore,
}));

vi.mock("#lib/stores/solo-session-instance.js", () => ({
  soloSessionStore: mocks.soloSessionStore,
}));

vi.mock("#lib/stores/session-journal.svelte.js", () => ({
  sessionJournalStore: mocks.sessionJournalStore,
}));

vi.mock("#lib/stores/quicknote.svelte.js", () => ({
  quickNoteStore: mocks.quickNoteStore,
}));

vi.mock("#lib/services/adventure/adventure-session-repository.js", () => ({
  adventureSessionRepository: {
    list: mocks.listAdventures,
  },
}));

vi.mock("#lib/services/adventure/configure-adventure-repository.js", () => ({
  configureAdventureRepository: mocks.configureAdventureRepository,
}));

import { SOLO_SAVE_INDEX_KEY } from "#lib/components/solo/solo-adventure-saves.js";
import FrontPageResumePlay from "./FrontPageResumePlay.svelte";

describe("FrontPageResumePlay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    mocks.vault.activeVaultId = "vault-1";
    mocks.vault.isInitialized = true;
    mocks.vault.isGuest = false;
    mocks.discoveryPolicyStore.aiDisabled = false;
    mocks.soloSessionStore.isActive = false;
    mocks.sessionJournalStore.controlState = "start";
    mocks.listAdventures.mockResolvedValue({
      effectiveActiveId: null,
      entries: [],
    });
  });

  it("renders nothing when no play activity is active", async () => {
    const { queryByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    await waitFor(() => {
      expect(mocks.listAdventures).toHaveBeenCalledWith("vault-1");
    });

    expect(queryByTestId("front-page-resume-play")).toBeNull();
  });

  it("renders Solo Tabletop Companion action when soloSessionStore.isActive is true", async () => {
    mocks.soloSessionStore.isActive = true;

    const { getByTestId, queryByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    expect(getByTestId("front-page-resume-play")).toBeTruthy();
    const soloButton = getByTestId("resume-play-solo");
    expect(soloButton.textContent).toContain("Solo Tabletop Companion");
    await fireEvent.click(soloButton);

    expect(mocks.soloSessionStore.resume).toHaveBeenCalledTimes(1);
    expect(queryByTestId("resume-play-journal")).toBeNull();
  });

  it("renders active AI GM adventure link when an active adventure exists", async () => {
    mocks.listAdventures.mockResolvedValue({
      effectiveActiveId: "adv-1",
      entries: [{ id: "adv-1", title: "The Sunken Keep", status: "active" }],
    });

    const { findByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    const link = await findByTestId("resume-play-adventure");
    expect(link.getAttribute("href")).toBe("/adventure");
    expect(link.textContent).toContain("The Sunken Keep");
  });

  it("hides AI GM adventure when aiDisabled is true", async () => {
    mocks.discoveryPolicyStore.aiDisabled = true;
    mocks.soloSessionStore.isActive = true;
    mocks.listAdventures.mockResolvedValue({
      effectiveActiveId: "adv-1",
      entries: [{ id: "adv-1", title: "The Sunken Keep", status: "active" }],
    });

    const { getByTestId, queryByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    expect(getByTestId("resume-play-solo")).toBeTruthy();
    expect(queryByTestId("resume-play-adventure")).toBeNull();
    expect(mocks.listAdventures).not.toHaveBeenCalled();
  });

  it("renders Session Journal action and opens it when clicked", async () => {
    mocks.sessionJournalStore.controlState = "resume";

    const { getByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    const journalBtn = getByTestId("resume-play-journal");
    expect(journalBtn.textContent).toContain("Resume Journal");

    await fireEvent.click(journalBtn);
    expect(mocks.sessionJournalStore.open).toHaveBeenCalledTimes(1);
    expect(mocks.quickNoteStore.openJournal).toHaveBeenCalledTimes(1);
  });

  it("does not re-call sessionJournalStore.open when controlState is already open", async () => {
    mocks.sessionJournalStore.controlState = "open";

    const { getByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    const journalBtn = getByTestId("resume-play-journal");
    expect(journalBtn.textContent).toContain("Open Journal");

    await fireEvent.click(journalBtn);
    expect(mocks.sessionJournalStore.open).not.toHaveBeenCalled();
    expect(mocks.quickNoteStore.openJournal).toHaveBeenCalledTimes(1);
  });

  it("stays hidden in guest mode even when play state is active", () => {
    mocks.soloSessionStore.isActive = true;
    mocks.sessionJournalStore.controlState = "resume";

    const { queryByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: true, isEmpty: false },
    });

    expect(queryByTestId("front-page-resume-play")).toBeNull();
    expect(mocks.listAdventures).not.toHaveBeenCalled();
  });

  it("stays hidden in empty vaults even when play state is active", () => {
    mocks.soloSessionStore.isActive = true;
    mocks.sessionJournalStore.controlState = "open";

    const { queryByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: true },
    });

    expect(queryByTestId("front-page-resume-play")).toBeNull();
    expect(mocks.listAdventures).not.toHaveBeenCalled();
  });

  it("handles adventure repository errors gracefully", async () => {
    mocks.listAdventures.mockRejectedValue(new Error("OPFS unavailable"));

    const { queryByTestId } = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    await waitFor(() => {
      expect(mocks.listAdventures).toHaveBeenCalledTimes(1);
    });

    expect(queryByTestId("front-page-resume-play")).toBeNull();
  });

  it("renders active /play/solo save link (even when aiDisabled) and deduplicates matching activeAdventure (#6444)", async () => {
    localStorage.setItem(
      SOLO_SAVE_INDEX_KEY,
      JSON.stringify({
        version: 1,
        vaultIds: ["solo-v1"],
        lastPlayed: { vaultId: "solo-v1", sessionId: "solo-s1" },
        pendingVault: null,
      }),
    );
    mocks.discoveryPolicyStore.aiDisabled = true;
    mocks.listAdventures.mockImplementation(async (vId: string) =>
      vId === "solo-v1"
        ? {
            effectiveActiveId: "solo-s1",
            entries: [
              { id: "solo-s1", title: "The Drowned Quay", status: "active" },
            ],
          }
        : { effectiveActiveId: null, entries: [] },
    );

    const first = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    const soloLink = await first.findByTestId("resume-play-solo-adventure");
    expect(soloLink.getAttribute("href")).toBe(
      "/play/solo?vault=solo-v1&session=solo-s1",
    );
    expect(soloLink.textContent).toContain("The Drowned Quay");
    first.unmount();

    // When activeAdventure in the same vault/session matches, deduplicate to one pill
    mocks.discoveryPolicyStore.aiDisabled = false;
    mocks.vault.activeVaultId = "solo-v1";
    const second = render(FrontPageResumePlay, {
      props: { isGuest: false, isEmpty: false },
    });

    await second.findByTestId("resume-play-adventure");
    expect(second.queryByTestId("resume-play-solo-adventure")).toBeNull();

    // Hidden in guest or empty vault even when solo index exists
    await second.rerender({ isGuest: true, isEmpty: false });
    expect(second.queryByTestId("front-page-resume-play")).toBeNull();
    await second.rerender({ isGuest: false, isEmpty: true });
    expect(second.queryByTestId("front-page-resume-play")).toBeNull();
  });
});
