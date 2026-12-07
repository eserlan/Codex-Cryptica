/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { flushSync, tick } from "svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({
  page: {
    url: new URL("http://localhost/"),
  },
  helpStore: {
    activeTour: null as unknown,
    hasSeen: vi.fn(() => false),
    startTour: vi.fn(),
    skipTour: vi.fn(),
  },
  vault: {
    isInitialized: true,
    activeVaultId: "v1" as string | null,
    allEntities: [] as unknown[],
  },
  session: { isGuestMode: false, isDemoMode: false },
  modal: {
    isAnyModalOpen: false,
    showZenMode: false,
    showVaultSwitcher: false,
  },
  milestones: { start: vi.fn(() => () => {}) },
}));

vi.mock("$app/environment", () => ({ browser: true }));
vi.mock("$app/state", async () => {
  const { reactiveImport } = await import("./test-help-store.svelte");
  return {
    page: {
      get url() {
        return h.page.url;
      },
      get route() {
        return reactiveImport.route;
      },
    },
  };
});
vi.mock("#lib/content/changelog/releases.json", () => ({
  default: [{ version: "0.9.0" }],
}));
vi.mock("#lib/stores/help.svelte.js", async () => {
  const { reactiveHelp } = await import("./test-help-store.svelte");
  return {
    helpStore: new Proxy(h.helpStore, {
      get(target, key) {
        if (key === "activeTour") return reactiveHelp.activeTour;
        return Reflect.get(target, key);
      },
      set(target, key, value) {
        if (key === "activeTour") reactiveHelp.activeTour = value;
        else Reflect.set(target, key, value);
        return true;
      },
    }),
  };
});
vi.mock("#lib/stores/vault.svelte.js", async () => {
  const { reactiveImport } = await import("./test-help-store.svelte");
  return {
    vault: {
      ...h.vault,
      get selectedEntityId() {
        return reactiveImport.selectedEntityId;
      },
    },
  };
});
vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: h.session,
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({ modalUIStore: h.modal }));
vi.mock("#lib/stores/help-assistant/help-runtime.js", () => ({
  helpContext: { current: { area: "other" } },
  helpAssistant: { isOpen: false },
  cifPopout: { connected: false },
}));
vi.mock("#lib/app/onboarding/tips/tips-runtime.js", () => ({
  tipsStore: {
    enabled: false,
    current: null,
    shouldAskOptIn: false,
    evaluate: () => {},
    reevaluate: () => {},
    answerOptIn: () => {},
    closeOptIn: () => {},
    act: () => {},
    dismiss: () => {},
  },
}));
vi.mock("#lib/services/help-assistant/help-highlight.svelte.js", () => ({
  helpHighlight: { current: null },
}));
vi.mock("#lib/services/help-assistant/help-availability.js", () => ({
  isHelpAssistantAvailable: () => false,
}));
vi.mock("#lib/app/onboarding/journey/journey-milestones-runtime.js", () => ({
  journeyMilestones: h.milestones,
}));
vi.mock("#lib/app/onboarding/journey/journey-runtime.js", async () => {
  const { JourneyStore } =
    await import("#lib/app/onboarding/journey/journey-store.svelte.js");
  const memory = () => {
    const data = new Map<string, string>();
    return {
      getItem: (k: string) => data.get(k) ?? null,
      setItem: (k: string, v: string) => void data.set(k, v),
      removeItem: (k: string) => void data.delete(k),
    };
  };
  return {
    journeyStore: new JourneyStore({
      storage: memory(),
      sessionStorage: memory(),
      clock: { now: () => 1 },
      area: () => "other",
      runGuide: async () => true,
      categoryIds: () => ["character", "location", "note"],
      askCifAvailable: () => false,
      askCif: () => {},
      tour: h.helpStore,
    }),
  };
});

import OnboardingHost from "./OnboardingHost.svelte";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { reactiveHelp, reactiveImport } from "./test-help-store.svelte";
import { journeyStore } from "#lib/app/onboarding/journey/journey-runtime.js";

describe("OnboardingHost", () => {
  beforeEach(() => {
    vi.useRealTimers();
    localStorage.clear();
    h.page.url = new URL("http://localhost/");
    reactiveImport.route.id = "/(app)";
    h.helpStore.hasSeen.mockReturnValue(false);
    reactiveHelp.activeTour = null;
    h.helpStore.startTour.mockClear();
    h.modal.isAnyModalOpen = false;
    h.session.isDemoMode = false;
    onboardingStore.goalInvitation = null;
    onboardingStore.chosenGoal = null;
    onboardingStore.lastSeenVersion = null;
    onboardingStore.showChangelog = false;
    onboardingStore.dismissedLandingPage = true;
    onboardingStore.dismissedWorldPage = true;
    onboardingStore.skipWelcomeScreen = true;
    onboardingStore.firstRunGuidanceActive = false;
    onboardingStore.publicImportHandoff = null;
    h.vault.allEntities = [];
    reactiveImport.selectedEntityId = null;
    journeyStore.exit();
    journeyStore.done();
  });

  it("shows the goal invitation instead of starting the tour", async () => {
    render(OnboardingHost);
    await tick();
    expect(screen.getByTestId("goal-invitation")).toBeTruthy();
    expect(h.helpStore.startTour).not.toHaveBeenCalled();
    expect(onboardingStore.firstRunGuidanceActive).toBe(true);
  });

  it("suppresses the goal invitation while FrontPage empty state is visible and shows it once dismissed", async () => {
    onboardingStore.dismissedWorldPage = false;
    onboardingStore.skipWelcomeScreen = true;
    h.vault.allEntities = [];
    render(OnboardingHost);
    await tick();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
    expect(onboardingStore.goalInvitation).toBeNull();

    onboardingStore.dismissedWorldPage = true;
    await tick();
    expect(screen.getByTestId("goal-invitation")).toBeTruthy();
  });

  it("shows the goal invitation on the direct-vault route once FrontPage empty state is dismissed", async () => {
    reactiveImport.route.id = "/(app)/vault/[id]";
    onboardingStore.dismissedWorldPage = false;
    h.vault.allEntities = [];
    render(OnboardingHost);
    await tick();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();

    onboardingStore.dismissedWorldPage = true;
    await tick();
    expect(screen.getByTestId("goal-invitation")).toBeTruthy();
  });

  it("defers the invitation while importing or viewing the imported root without recording a choice", async () => {
    onboardingStore.publicImportHandoff = "pending";
    render(OnboardingHost);
    await tick();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
    expect(onboardingStore.firstRunGuidanceActive).toBe(true);

    reactiveImport.selectedEntityId = "imported-root";
    onboardingStore.publicImportHandoff = { rootId: "imported-root" };
    await tick();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
    expect(onboardingStore.goalInvitation).toBeNull();
    expect(onboardingStore.firstRunGuidanceActive).toBe(true);

    onboardingStore.publicImportHandoff = null;
    await tick();
    expect(screen.getByTestId("goal-invitation")).toBeTruthy();
  });

  it("defers competing prompts during a public import and releases them without persisting a dismissal", async () => {
    h.helpStore.hasSeen.mockReturnValue(true);
    onboardingStore.publicImportHandoff = "pending";
    render(OnboardingHost);
    await tick();
    expect(onboardingStore.firstRunGuidanceActive).toBe(true);

    reactiveImport.selectedEntityId = "imported-root";
    onboardingStore.publicImportHandoff = { rootId: "imported-root" };
    await tick();
    expect(onboardingStore.firstRunGuidanceActive).toBe(true);

    reactiveImport.route.id = "/(app)/table";
    await tick();
    expect(onboardingStore.firstRunGuidanceActive).toBe(false);
    expect(onboardingStore.goalInvitation).toBeNull();

    reactiveImport.route.id = "/(app)";
    await tick();
    expect(onboardingStore.firstRunGuidanceActive).toBe(true);

    reactiveImport.selectedEntityId = "another-root";
    await tick();
    expect(onboardingStore.firstRunGuidanceActive).toBe(false);

    onboardingStore.publicImportHandoff = "pending";
    await tick();
    expect(onboardingStore.firstRunGuidanceActive).toBe(true);

    onboardingStore.publicImportHandoff = null;
    await tick();
    expect(onboardingStore.firstRunGuidanceActive).toBe(false);
  });

  it("releases the import blocker after leaving the root detail route", async () => {
    reactiveImport.selectedEntityId = "imported-root";
    onboardingStore.publicImportHandoff = { rootId: "imported-root" };
    h.page.url = new URL("http://localhost/table");
    reactiveImport.route.id = "/(app)/table";

    render(OnboardingHost);
    await tick();

    expect(screen.getByTestId("goal-invitation")).toBeTruthy();
  });

  it("does not show it to a user who already took the tour, or in a demo", async () => {
    h.helpStore.hasSeen.mockReturnValue(true);
    const first = render(OnboardingHost);
    await tick();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
    first.unmount();

    h.helpStore.hasSeen.mockReturnValue(false);
    h.session.isDemoMode = true;
    render(OnboardingHost);
    await tick();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
  });

  it("closing records the dismissal and frees other prompts", async () => {
    render(OnboardingHost);
    await tick();
    await fireEvent.click(screen.getByTestId("goal-invitation-close"));
    expect(onboardingStore.goalInvitation).toBe("dismissed");
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
    flushSync();
    expect(onboardingStore.firstRunGuidanceActive).toBe(false);
    expect(h.helpStore.startTour).not.toHaveBeenCalled();
  });

  it("choosing a goal starts its journey card and remembers the goal", async () => {
    render(OnboardingHost);
    await tick();
    await fireEvent.click(screen.getByTestId("goal-invitation-world"));
    expect(onboardingStore.goalInvitation).toBe("goal");
    expect(onboardingStore.chosenGoal).toBe("world");
    expect(screen.getByTestId("journey-card")).toBeTruthy();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
    flushSync();
    expect(onboardingStore.firstRunGuidanceActive).toBe(true);
  });

  it("explore offers the tour, which starts only on tap", async () => {
    render(OnboardingHost);
    await tick();
    await fireEvent.click(screen.getByTestId("goal-invitation-explore"));
    expect(onboardingStore.goalInvitation).toBe("explore");
    expect(h.helpStore.startTour).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByTestId("goal-invitation-tour"));
    expect(h.helpStore.startTour).toHaveBeenCalledWith("initial-onboarding");
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
  });

  it("waits while a modal is open", async () => {
    h.modal.isAnyModalOpen = true;
    render(OnboardingHost);
    await tick();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
  });

  it("listens for milestones while mounted", () => {
    render(OnboardingHost);
    expect(h.milestones.start).toHaveBeenCalled();
  });

  it("shows the changelog to an onboarded user with an unseen release", async () => {
    vi.useFakeTimers();
    h.helpStore.hasSeen.mockReturnValue(true);
    onboardingStore.lastSeenVersion = "0.1.0";
    render(OnboardingHost);
    await vi.advanceTimersByTimeAsync(2100);
    expect(onboardingStore.showChangelog).toBe(true);
  });

  it("cancels the changelog timer when the host unmounts", async () => {
    vi.useFakeTimers();
    h.helpStore.hasSeen.mockReturnValue(true);
    onboardingStore.lastSeenVersion = "0.1.0";
    const host = render(OnboardingHost);
    await tick();
    host.unmount();
    await vi.advanceTimersByTimeAsync(2100);
    expect(onboardingStore.showChangelog).toBe(false);
  });

  it("cancels the changelog timer when its effect is superseded", async () => {
    vi.useFakeTimers();
    h.helpStore.hasSeen.mockReturnValue(true);
    onboardingStore.lastSeenVersion = "0.1.0";
    render(OnboardingHost);
    await tick();
    onboardingStore.lastSeenVersion = "0.9.0";
    await tick();
    await vi.advanceTimersByTimeAsync(2100);
    expect(onboardingStore.showChangelog).toBe(false);
  });

  it("steps aside when a tour starts, so the two never show together", async () => {
    render(OnboardingHost);
    await tick();
    expect(screen.getByTestId("goal-invitation")).toBeTruthy();
    reactiveHelp.activeTour = { id: "initial-onboarding" };
    await tick();
    flushSync();
    await tick();
    expect(screen.queryByTestId("goal-invitation")).toBeNull();
    expect(onboardingStore.goalInvitation).toBeNull();
  });
});
