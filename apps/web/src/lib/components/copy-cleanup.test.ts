/** @vitest-environment jsdom */

import { render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";

vi.mock("$app/navigation", () => ({ goto: vi.fn() }));
vi.mock("$app/paths", () => ({ resolve: (p: string) => p || "/" }));
vi.mock("$app/state", () => ({
  page: { url: new URL("http://localhost/?demo=1") },
}));

const mockOracle = vi.hoisted(() => ({
  connectionMode: "system-proxy",
  apiKey: null,
  settings: {
    imageProvider: "cloudflare",
    cfImageModel: "default",
  },
  init: vi.fn(),
  clearKey: vi.fn(),
  messages: [],
  isLoading: false,
  isThinking: false,
  error: null,
}));

vi.mock("#lib/stores/oracle.svelte.js", () => ({ oracle: mockOracle }));
vi.mock("../stores/oracle.svelte.ts", () => ({ oracle: mockOracle }));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isGuest: false,
    isInitialized: true,
    isLoading: false,
    isSyncing: false,
    isDemo: true,
    errorMessage: null,
    failedFiles: [],
    allEntities: [{ id: "1" }, { id: "2" }],
    entities: {},
    selectedEntityId: null,
    activeVaultId: "v1",
  },
}));

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: {
    currentThemeId: "fantasy",
    jargon: {
      vault: "Archive",
      entity: "Chronicle",
      entity_plural: "Chronicles",
    },
    resolveJargon: (_key: string, count: number) =>
      count === 1 ? "Chronicle" : "Chronicles",
  },
}));

vi.mock("#lib/stores/graph.svelte.js", () => ({
  graph: {
    activeCategories: new Set(),
    activeLabels: new Set(),
    labelFilterMode: "any",
    timelineMode: true,
    timelineAxis: "x",
    isLayoutRunning: false,
    toggleCategoryFilter: vi.fn(),
    clearCategoryFilters: vi.fn(),
    toggleLabelFilter: vi.fn(),
    toggleLabelFilterMode: vi.fn(),
    clearLabelFilters: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/session-mode.svelte.js", () => ({
  sessionModeStore: {
    sharedMode: false,
    isGuestMode: false,
    isDemoMode: true,
    guestUsername: null,
  },
}));

vi.mock("#lib/stores/ui/notification.svelte.js", () => ({
  notificationStore: { confirm: vi.fn(), notify: vi.fn() },
}));
vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    pendingCreateEntity: false,
    pendingCreateDate: null,
    closeSettings: vi.fn(),
    openVaultSwitcher: vi.fn(),
  },
}));
vi.mock("#lib/stores/ui/layout-ui.svelte.js", () => ({
  layoutUIStore: { isMobile: false },
}));
vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: {
    entityDiscoveryMode: "suggest",
    connectionDiscoveryMode: "suggest",
    aiDisabled: false,
  },
}));
vi.mock("#lib/stores/ui/guided-mode.svelte.js", () => ({
  guidedModeStore: { enabled: false },
}));
vi.mock("#lib/stores/online.svelte.js", () => ({
  onlineStatus: { isOnline: true },
}));
vi.mock("#lib/stores/categories.svelte.js", () => ({
  categories: { list: [{ id: "character", name: "Character" }] },
}));
vi.mock("#lib/stores/system-profile.svelte.js", () => ({
  systemProfileStore: { activeProfile: null },
}));
vi.mock("#lib/stores/entity-templates/entity-template-store.svelte.js", () => ({
  entityTemplateStore: {
    loaded: false,
    templatesFor: () => [],
    effectiveDefaultFor: () => null,
  },
}));
vi.mock("#lib/stores/proposer.svelte.js", () => ({
  proposerStore: { draftEntity: null, clearDraftEntity: vi.fn() },
}));
vi.mock("#lib/services/demo.js", () => ({
  demoService: { convertToWorld: vi.fn(), startDemo: vi.fn() },
}));
vi.mock("#lib/services/EntityTemplateService.svelte.js", () => ({
  entityTemplateService: { resolveTemplate: vi.fn() },
}));
vi.mock("#lib/services/help-assistant/help-availability.js", () => ({
  isHelpAssistantAvailable: () => false,
}));
vi.mock("#lib/app/onboarding/tips/tips-runtime.js", () => ({
  tipsStore: { enabled: true },
}));

import OracleStatus from "./oracle/OracleStatus.svelte";
import AISettings from "./settings/AISettings.svelte";
import VaultSettings from "./settings/VaultSettings.svelte";
import VaultControls from "./VaultControls.svelte";
import { FEATURE_HINTS } from "#lib/config/help-feature-hints.js";
import geminiApiKeyGuide from "#lib/content/help/gemini-api-key.md?raw";

describe("UX F6 plain copy cleanup", () => {
  it("shows 'Free shared AI' instead of 'System Proxy' in OracleStatus", () => {
    render(OracleStatus);
    expect(screen.getByText("Free shared AI")).toBeTruthy();
    expect(screen.queryByText(/system proxy/i)).toBeNull();
  });

  it("shows 'Free shared AI' instead of 'System Proxy' in AISettings", () => {
    render(AISettings);
    expect(screen.getByText("Free shared AI")).toBeTruthy();
    expect(screen.queryByText(/system proxy/i)).toBeNull();
  });

  it("renders Demo Mode without literal markdown asterisks in VaultSettings", () => {
    const { container } = render(VaultSettings);
    expect(container.textContent).not.toContain("**Demo Mode**");
    expect(container.textContent).not.toContain(
      "Transmuting Exploration into Reality",
    );
    expect(screen.getByText("Demo Mode").tagName).toBe("STRONG");
  });

  it("uses neutral NOTE/NOTES counter in VaultControls even under themed jargon", () => {
    render(VaultControls);
    const count = screen.getByTestId("entity-count");
    expect(count.textContent?.replace(/\s+/g, " ").trim()).toBe("2 NOTES");
    expect(count.textContent).not.toContain("CHRONICLES");
    expect(count.textContent).not.toContain("DATA NODES");
  });

  it("uses 'Free shared AI' in Oracle help guide and feature hints", () => {
    expect(geminiApiKeyGuide).toContain("**Free shared AI**");
    expect(geminiApiKeyGuide).not.toContain(
      "shows whether you are using the **System Proxy**",
    );
    expect(FEATURE_HINTS["oracle-connection-modes"]?.content).toContain(
      "Free shared AI",
    );
    expect(FEATURE_HINTS["oracle-connection-modes"]?.content).not.toContain(
      "System Proxy",
    );
    expect(FEATURE_HINTS["oracle-memory"]?.content).toContain("Free shared AI");
    expect(FEATURE_HINTS["oracle-memory"]?.content).not.toContain(
      "System Proxy",
    );
    expect(FEATURE_HINTS["lore-oracle"]?.content).toContain("Free shared AI");
    expect(FEATURE_HINTS["lore-oracle"]?.content).not.toContain("system proxy");
  });
});
