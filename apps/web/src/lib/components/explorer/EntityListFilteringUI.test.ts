/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import EntityList from "./EntityList.svelte";
import { explorerUIStore } from "#lib/stores/ui/explorer-ui.svelte.js";

vi.mock("$app/paths", () => ({
  base: "",
  asset: (p: string) => p,
  resolve: (p: string) => p,
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    activeVaultId: "vault-1",
    allEntities: [
      {
        id: "e1",
        title: "City Guard",
        type: "npc",
        labels: ["NPC", "Guard"],
        status: "active",
        content: "",
      },
      {
        id: "e2",
        title: "Castle Guard",
        type: "npc",
        labels: ["Guard", "Castle"],
        status: "active",
        content: "",
      },
      {
        id: "e3",
        title: "Merchant",
        type: "npc",
        labels: ["NPC", "MerchantLabel"], // Avoid title collision
        status: "active",
        content: "",
      },
      {
        id: "e4",
        title: "King Arthur",
        type: "npc",
        aliases: ["Wart", "High King"],
        status: "active",
        content: "",
      },
      {
        id: "e5",
        title: "Dallan",
        type: "npc",
        labels: ["past", "historical"],
        status: "active",
        content: "",
      },
    ],
  },
}));

vi.mock("#lib/stores/categories.svelte.js", () => ({
  categories: {
    list: [{ id: "npc", label: "NPC", icon: "user", color: "#fff" }],
    getCategory: () => ({ icon: "user" }),
  },
}));

vi.mock("#lib/utils/icon.js", () => ({
  getIconClass: () => "",
}));

describe("EntityList Filtering", () => {
  beforeEach(() => {
    explorerUIStore.explorerViewMode = "list";
    explorerUIStore.clearLabelFilters();
  });

  // jsdom has no layout: this pins the rule that the row's own width, not the
  // window's, decides whether labels may sit beside the name (#6840).
  it("puts labels on their own line unless the row itself is wide", () => {
    render(EntityList);
    const labels = screen.getAllByTestId("entity-list-item-labels")[0];
    expect(labels.closest('[data-testid="entity-list-item"]')).toHaveProperty(
      "className",
      expect.stringContaining("@container"),
    );
    const classes = labels.className.split(/\s+/);
    expect(classes).toEqual(expect.arrayContaining(["w-full", "order-last"]));
    expect(classes.filter((c) => /^(sm|md|lg):/.test(c))).toEqual([]);
  });

  it("clears search text and type filters when another view asks for one label", async () => {
    render(EntityList);
    const search = screen.getByPlaceholderText(
      "Search entities...",
    ) as HTMLInputElement;
    await fireEvent.input(search, { target: { value: "Merchant" } });
    await fireEvent.click(screen.getByLabelText("Filter by NPC"));
    await waitFor(() => expect(screen.queryByText("Dallan")).toBeNull());

    explorerUIStore.showOnlyLabel("historical");

    await waitFor(() => expect(screen.getByText("Dallan")).toBeTruthy());
    expect(search.value).toBe("");
    expect(
      screen.getByLabelText("Filter by NPC").getAttribute("aria-pressed"),
    ).toBe("false");
    expect(screen.queryByText("Merchant")).toBeNull();

    // A later search is not cleared again by the same request.
    await fireEvent.input(search, { target: { value: "zzz" } });
    await waitFor(() => expect(screen.queryByText("Dallan")).toBeNull());
    expect(search.value).toBe("zzz");
  });

  it("filters entities when a label pill is clicked", async () => {
    render(EntityList);

    // Initial state: all 3 entities visible
    expect(screen.getByText("City Guard")).not.toBeNull();
    expect(screen.getByText("Castle Guard")).not.toBeNull();
    expect(screen.getByText("Merchant")).not.toBeNull();

    // Find and click "MerchantLabel" label pill
    const merchantPill = screen.getByText(/MerchantLabel/i);
    await fireEvent.click(merchantPill);
    await waitFor(() => {
      // Should only show Merchant
      expect(screen.queryByText("City Guard")).toBeNull();
      expect(screen.queryByText("Castle Guard")).toBeNull();
      expect(screen.getByText("Merchant")).not.toBeNull();
    });
  });

  it("applies AND logic for multiple label filters", async () => {
    render(EntityList);

    // Click "Guard" pill
    const guardPill = screen.getAllByText("GUARD")[0];
    await fireEvent.click(guardPill);
    await waitFor(() => {
      // Shows both guards
      expect(screen.getByText("City Guard")).not.toBeNull();
      expect(screen.getByText("Castle Guard")).not.toBeNull();
      expect(screen.queryByText("Merchant")).toBeNull();
    });

    // Ctrl+Click "NPC" pill
    const npcPill = screen.getAllByText("NPC")[0];
    await fireEvent.click(npcPill, { ctrlKey: true });
    await waitFor(() => {
      // Should only show "City Guard" (has both Guard and NPC)
      expect(screen.getByText("City Guard")).not.toBeNull();
      expect(screen.queryByText("Castle Guard")).toBeNull();
    });
    expect(screen.queryByText("Merchant")).toBeNull();
  });

  it("surfaces entities when searching for their labels", async () => {
    render(EntityList);

    const searchInput = screen.getByPlaceholderText("Search entities...");
    await fireEvent.input(searchInput, { target: { value: "MerchantLabel" } });

    // Should show "Merchant" because it has the "MerchantLabel" label
    // "Merchant" title doesn't contain "MerchantLabel"
    expect(screen.queryByText("City Guard")).toBeNull();
    expect(screen.queryByText("Castle Guard")).toBeNull();
    expect(screen.getByText("Merchant")).not.toBeNull();
  });

  it("surfaces entities when searching for their aliases", async () => {
    render(EntityList);

    const searchInput = screen.getByPlaceholderText("Search entities...");
    await fireEvent.input(searchInput, { target: { value: "Wart" } });

    // Should show "King Arthur" because it has the "Wart" alias
    expect(screen.queryByText("City Guard")).toBeNull();
    expect(screen.getByText("King Arthur")).not.toBeNull();
  });

  it("surfaces entities when searching for their labels with '#' prefix", async () => {
    render(EntityList);

    const searchInput = screen.getByPlaceholderText("Search entities...");
    await fireEvent.input(searchInput, { target: { value: "#past" } });

    // Should show "Dallan" because it has the "past" label
    expect(screen.queryByText("City Guard")).toBeNull();
    expect(screen.getByText("Dallan")).not.toBeNull();
  });

  it("surfaces entities when searching for their labels with '@' prefix", async () => {
    render(EntityList);

    const searchInput = screen.getByPlaceholderText("Search entities...");
    await fireEvent.input(searchInput, { target: { value: "@guard" } });

    // Should show "City Guard" and "Castle Guard"
    expect(screen.getByText("City Guard")).not.toBeNull();
    expect(screen.getByText("Castle Guard")).not.toBeNull();
    expect(screen.queryByText("Merchant")).toBeNull();
  });

  it("supports combined text and structured query searches", async () => {
    render(EntityList);

    const searchInput = screen.getByPlaceholderText("Search entities...");
    await fireEvent.input(searchInput, { target: { value: "Dallan #past" } });

    // Should show "Dallan"
    expect(screen.getByText("Dallan")).not.toBeNull();
    expect(screen.queryByText("King Arthur")).toBeNull();
  });

  it("clears label filters when removal button is clicked", async () => {
    render(EntityList);

    // Apply filter
    await fireEvent.click(screen.getByText(/MerchantLabel/i));
    await waitFor(() => {
      expect(screen.queryByText("City Guard")).toBeNull();
    });

    // Find removal button (X) for the active filter pill
    const clearButton = screen.getByLabelText(/Remove MerchantLabel filter/i);
    await fireEvent.click(clearButton);
    await waitFor(() => {
      // All should be back
      expect(screen.getByText("City Guard")).not.toBeNull();
      expect(screen.getByText("Castle Guard")).not.toBeNull();
      expect(screen.getByText("Merchant")).not.toBeNull();
    });
  });

  it("renders label pills container with responsive styling classes for better mobile experience", () => {
    render(EntityList);

    const merchantPill = screen.getByText(/MerchantLabel/i);
    const container = merchantPill.parentElement;
    expect(container).not.toBeNull();

    // Verify responsive mobile layout classes exist
    expect(container?.className).toContain("w-full");
    expect(container?.className).toContain("order-last");
    expect(container?.className).toContain("pl-9");
    expect(container?.className).toContain("md:order-none");
    expect(container?.className).toContain("md:w-auto");
  });

  it("exposes accessible filter labels and aria-pressed state on label pills", async () => {
    render(EntityList);

    const guardPill = screen.getAllByText("GUARD")[0];
    expect(guardPill.getAttribute("aria-pressed")).toBe("false");
    expect(guardPill.getAttribute("aria-label")).toBe("Filter by label #Guard");

    await fireEvent.click(guardPill);
    await waitFor(() => {
      expect(guardPill.getAttribute("aria-pressed")).toBe("true");
      expect(guardPill.getAttribute("aria-label")).toBe(
        "Clear filter for label #Guard",
      );
    });
  });
});
