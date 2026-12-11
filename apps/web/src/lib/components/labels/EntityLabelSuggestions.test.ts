/** @vitest-environment jsdom */
import { render, screen, fireEvent, waitFor } from "@testing-library/svelte";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { Entity } from "schema";

const env = vi.hoisted(() => ({
  vault: {
    activeVaultId: "vault-1",
    isGuest: false,
    defaultVisibility: "visible",
    entities: {} as Record<string, Entity>,
    labelIndex: ["merchant", "veteran"],
    updateEntity: vi.fn().mockResolvedValue(true),
  },
  policy: { aiDisabled: false },
  dismissed: [] as string[],
  suggest: vi.fn(),
  dismiss: vi.fn(),
}));
vi.mock("#lib/stores/vault.svelte.js", () => ({ vault: env.vault }));
vi.mock("#lib/stores/ui/discovery-policy.svelte.js", () => ({
  discoveryPolicyStore: env.policy,
}));
vi.mock("#lib/services/label-suggestions.js", () => ({
  labelSuggestionService: {
    dismissed: () => env.dismissed,
    dismiss: (...args: [string, string, string[]]) => {
      env.dismiss(...args);
      env.dismissed = [...env.dismissed, ...args[2]];
    },
    suggest: env.suggest,
  },
}));

import EntityLabelSuggestions from "./EntityLabelSuggestions.svelte";

function entity(patch: Partial<Entity> = {}): Entity {
  return {
    id: "hero",
    title: "The Hero",
    type: "character",
    content: "A veteran merchant who trades in rare goods.",
    labels: ["custom"],
    aliases: [],
    connections: [],
    status: "active",
    ...patch,
  };
}

describe("EntityLabelSuggestions", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    env.vault.isGuest = false;
    env.policy.aiDisabled = false;
    env.vault.entities = { hero: entity() };
    env.dismissed = [];
    env.suggest.mockResolvedValue([
      { label: "smuggler", existing: false, evidence: "trades in rare goods" },
    ]);
    env.vault.updateEntity.mockResolvedValue(true);
  });

  it("proposes local candidates without contacting AI or changing labels, accepts all in one update", async () => {
    render(EntityLabelSuggestions, { entityId: "hero" });
    expect(
      screen.getByRole("button", { name: "Add merchant (existing label)" }),
    ).toBeTruthy();
    expect(env.suggest).not.toHaveBeenCalled();
    expect(env.vault.updateEntity).not.toHaveBeenCalled();

    // A manual label was added since proposals were formed.
    env.vault.entities.hero.labels.push("manual");
    await fireEvent.click(screen.getByRole("button", { name: "Accept all" }));
    expect(env.vault.updateEntity).toHaveBeenCalledTimes(1);
    expect(env.vault.updateEntity).toHaveBeenCalledWith("hero", {
      labels: ["custom", "manual", "merchant", "veteran"],
    });
  });

  it("keeps local suggestions behind a closed disclosure", () => {
    render(EntityLabelSuggestions, { entityId: "hero" });
    const disclosure = screen.getByTestId(
      "local-label-suggestions",
    ) as HTMLDetailsElement;

    expect(disclosure.open).toBe(false);
    expect(disclosure.querySelector("summary")?.textContent).toContain(
      "Suggested labels (2)",
    );
  });

  it("dismisses one or all without updating the entity", async () => {
    render(EntityLabelSuggestions, { entityId: "hero" });
    await fireEvent.click(
      screen.getByRole("button", { name: "Dismiss merchant" }),
    );
    expect(
      screen.queryByRole("button", { name: "Add merchant (existing label)" }),
    ).toBeNull();
    expect(
      screen.getByRole("button", { name: "Add veteran (existing label)" }),
    ).toBeTruthy();
    await fireEvent.click(screen.getByRole("button", { name: "Dismiss all" }));
    expect(screen.queryByText(/^Suggested labels/)).toBeNull();
    // The dismissal is announced without taking up space in the layout.
    const status = screen.getByRole("status");
    expect(status.textContent).toContain("Suggestions dismissed.");
    expect(status.className).toBe("sr-only");
    expect(env.dismissed).toEqual(["merchant", "veteran"]);
    expect(env.vault.updateEntity).not.toHaveBeenCalled();

    // Editing the entity must not re-suggest previously dismissed labels.
    env.vault.entities.hero = entity({
      content: "A veteran merchant who trades in rare goods and relics.",
    });
    expect(
      screen.queryByRole("button", { name: "Add merchant (existing label)" }),
    ).toBeNull();
    expect(
      screen.queryByRole("button", { name: "Add veteran (existing label)" }),
    ).toBeNull();
  });

  it("keeps local classification available while AI is disabled and never renders for guests", () => {
    env.policy.aiDisabled = true;
    const view = render(EntityLabelSuggestions, { entityId: "hero" });
    expect(
      screen.getByRole("button", { name: "Add merchant (existing label)" }),
    ).toBeTruthy();
    expect(screen.queryByText("Suggest labels with AI")).toBeNull();
    view.unmount();
    env.vault.isGuest = true;
    render(EntityLabelSuggestions, { entityId: "hero" });
    expect(screen.queryByTestId("entity-label-suggestions")).toBeNull();
  });

  it("marks new labels and sends only after explicit AI action; accepting one saves only that label", async () => {
    render(EntityLabelSuggestions, { entityId: "hero" });
    expect(env.suggest).not.toHaveBeenCalled();
    await fireEvent.click(screen.getByText("Suggest labels with AI"));
    expect(env.suggest).not.toHaveBeenCalled();
    await fireEvent.click(
      screen.getByRole("button", { name: "Analyse with AI" }),
    );
    const proposal = await screen.findByRole("button", {
      name: "Add smuggler (new label)",
    });
    await fireEvent.click(proposal);
    expect(env.vault.updateEntity).toHaveBeenCalledWith("hero", {
      labels: ["custom", "smuggler"],
    });
  });

  it("ignores a late request after navigating to another entity and aborts it", async () => {
    let resolve!: (value: unknown) => void;
    env.suggest.mockReturnValueOnce(
      new Promise((r) => {
        resolve = r;
      }),
    );
    env.vault.entities.other = entity({
      id: "other",
      title: "Other",
      content: "An empty house on the hill.",
      type: "location",
    });
    const view = render(EntityLabelSuggestions, { entityId: "hero" });
    await fireEvent.click(screen.getByText("Suggest labels with AI"));
    await fireEvent.click(
      screen.getByRole("button", { name: "Analyse with AI" }),
    );
    const signal = env.suggest.mock.calls[0][3] as AbortSignal;
    await view.rerender({ entityId: "other" });
    expect(signal.aborted).toBe(true);
    resolve([{ label: "smuggler", existing: false, evidence: "trades" }]);
    await waitFor(() =>
      expect(
        screen.queryByRole("button", { name: "Add smuggler (new label)" }),
      ).toBeNull(),
    );
    expect(env.vault.updateEntity).not.toHaveBeenCalled();
  });

  it("does not offer AI for a hidden entity and reports a provider failure without removing local choices", async () => {
    env.vault.entities.hero.labels.push("hidden");
    const view = render(EntityLabelSuggestions, { entityId: "hero" });
    expect(screen.queryByText("Suggest labels with AI")).toBeNull();
    view.unmount();
    env.vault.entities.hero = entity();
    env.suggest.mockRejectedValueOnce(new Error("offline"));
    render(EntityLabelSuggestions, { entityId: "hero" });
    await fireEvent.click(screen.getByText("Suggest labels with AI"));
    await fireEvent.click(
      screen.getByRole("button", { name: "Analyse with AI" }),
    );
    await screen.findByText(/AI suggestions unavailable/);
    expect(
      screen.getByRole("button", { name: "Add merchant (existing label)" }),
    ).toBeTruthy();
    env.vault.updateEntity.mockResolvedValueOnce(false);
    await fireEvent.click(
      screen.getByRole("button", { name: "Add merchant (existing label)" }),
    );
    await screen.findByText("Could not add labels. Try again.");
  });
});
