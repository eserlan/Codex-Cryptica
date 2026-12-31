/** @vitest-environment jsdom */

import { fireEvent, render, screen } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import ZenSidebar from "./ZenSidebar.svelte";

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    isGuest: false,
    defaultVisibility: "visible",
    removeLabel: vi.fn().mockResolvedValue(undefined),
  },
}));

vi.mock("#lib/stores/oracle.svelte.js", () => ({
  oracle: {
    apiKey: "",
    activeStyleTitle: "",
    isVisualizingEntity: () => false,
    drawEntity: vi.fn(),
  },
}));

vi.mock("#lib/stores/guest-chat.svelte.js", () => ({
  guestChatStore: { openChat: vi.fn() },
}));

vi.mock("#lib/stores/theme.svelte.js", () => ({
  themeStore: { activeTheme: { id: "default" } },
}));

vi.mock("#lib/services/RevisionService.svelte.js", () => ({
  revisionService: { isRevising: false },
}));

vi.mock("#lib/stores/ui/modal-ui.svelte.js", () => ({
  modalUIStore: {
    openPortraitPicker: vi.fn(),
    openSilhouettePicker: vi.fn(),
  },
}));

vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: { aiDisabled: false },
}));

vi.mock("#lib/components/labels/LabelInput.svelte", () => ({
  default: vi.fn(),
}));

vi.mock("#lib/components/labels/EntityLabelSuggestions.svelte", () => ({
  default: vi.fn(),
}));

vi.mock("./ZenConnections.svelte", () => ({ default: vi.fn() }));
vi.mock("#lib/components/entity-detail/EntityActionMenu.svelte", () => ({
  default: vi.fn(),
}));
vi.mock("#lib/components/entity-detail/PortraitImage.svelte", () => ({
  default: vi.fn(),
}));
vi.mock("#lib/components/entity-detail/NoImageRow.svelte", () => ({
  default: vi.fn(),
}));

const entity = {
  id: "npc-1",
  title: "Bramwell",
  type: "character",
  labels: ["merchant"],
  aliases: [],
  content: "",
  connections: [],
} as any;

describe("ZenSidebar clickable labels", () => {
  it("renders plain read-only spans when onFilterLabel is not provided (e.g. popout or unsupported route)", () => {
    render(ZenSidebar, {
      props: {
        entity,
        editState: { isEditing: false, image: "" },
        resolvedImageUrl: "",
        onShowLightbox: vi.fn(),
        onNavigate: vi.fn(),
        onDelete: vi.fn().mockResolvedValue(undefined),
        isPopout: true,
      },
    });

    expect(screen.queryByTestId("label-badge-filter")).toBeNull();
    expect(screen.getByText("merchant").tagName).toBe("SPAN");
  });

  it("renders interactive filter button and invokes onFilterLabel when provided", async () => {
    const onFilterLabel = vi.fn();
    render(ZenSidebar, {
      props: {
        entity,
        editState: { isEditing: false, image: "" },
        resolvedImageUrl: "",
        onShowLightbox: vi.fn(),
        onNavigate: vi.fn(),
        onDelete: vi.fn().mockResolvedValue(undefined),
        activeLabels: new Set(["merchant"]),
        onFilterLabel,
      },
    });

    const btn = screen.getByTestId("label-badge-filter");
    expect(btn.getAttribute("aria-pressed")).toBe("true");
    expect(btn.getAttribute("aria-label")).toBe(
      "Clear filter for label #merchant",
    );

    await fireEvent.click(btn);
    expect(onFilterLabel).toHaveBeenCalledTimes(1);
    expect(onFilterLabel.mock.calls[0]?.[0]).toBe("merchant");
  });
});
