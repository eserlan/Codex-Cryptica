/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import { AdventureStartDraft } from "./adventure-start-draft.svelte.js";
import { initialSession } from "#lib/stores/oracle/adventure-session.js";
import type { AdventureJsonV1 } from "@codex/adventure-engine";
import AdventureStart from "./AdventureStart.svelte";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";

function manager(
  start: (...args: unknown[]) => Promise<unknown>,
  errorMessage: string | null = null,
) {
  return { start, errorMessage, errorCause: null, session: null } as any;
}

/** A start that commits an opening turn, as the real manager does. */
function committingStart(m: any) {
  return vi.fn(async () => {
    m.session = { turns: [{ id: "opening" }], pendingRoll: null };
  });
}

async function fillForm() {
  await fireEvent.input(screen.getByLabelText("Adventure title"), {
    target: { value: "The Lantern Road" },
  });
  await fireEvent.input(screen.getByLabelText("Premise"), {
    target: { value: "A lantern has gone dark at the edge of town." },
  });
  await fireEvent.input(screen.getByLabelText("Player character"), {
    target: { value: "Mara" },
  });
}

describe("AdventureStart", () => {
  it("clears the drafted fields after a successful start", async () => {
    const m = manager(async () => undefined);
    const start = committingStart(m);
    m.start = start;
    render(AdventureStart, {
      props: { manager: m, vaultId: "vault-1" },
    });

    await fillForm();
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );

    expect(start).toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Adventure title") as HTMLInputElement).value,
    ).toBe("");
  });

  it("keeps the drafted fields when the start fails", async () => {
    const start = vi.fn(async () => {
      throw new Error("offline");
    });
    render(AdventureStart, {
      props: { manager: manager(start), vaultId: "vault-1" },
    });

    await fillForm();
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );

    expect(start).toHaveBeenCalled();
    // The whole point: nothing typed is lost just because generation failed.
    expect(
      (screen.getByLabelText("Adventure title") as HTMLInputElement).value,
    ).toBe("The Lantern Road");
    expect(
      (screen.getByLabelText("Premise") as HTMLTextAreaElement).value,
    ).toBe("A lantern has gone dark at the edge of town.");
    expect(
      (screen.getByLabelText("Player character") as HTMLInputElement).value,
    ).toBe("Mara");
  });

  it("keeps the drafted fields when start resolves but the opening generation failed", async () => {
    // manager.start() resolves normally even when generateOpening() fails
    // internally — it catches its own errors and sets errorMessage instead
    // of rethrowing. A resolved promise here must NOT be read as success.
    const start = vi.fn(async () => undefined);
    const m = manager(start);
    render(AdventureStart, {
      props: { manager: m, vaultId: "vault-1" },
    });

    await fillForm();
    m.errorMessage = "Failed to fetch";
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );

    expect(start).toHaveBeenCalled();
    expect(
      (screen.getByLabelText("Adventure title") as HTMLInputElement).value,
    ).toBe("The Lantern Road");
  });

  it("shows fixed failure copy even when the manager does not set errorMessage", async () => {
    const start = vi.fn(async () => {
      throw new Error("private storage detail");
    });
    render(AdventureStart, {
      props: { manager: manager(start), vaultId: "vault-1" },
    });

    await fillForm();
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );

    expect(start).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("alert").textContent).toMatch(
      /could not start this adventure/i,
    );
    expect(screen.getByRole("alert").textContent).not.toContain("private");
    expect(
      (screen.getByLabelText("Adventure title") as HTMLInputElement).value,
    ).toBe("The Lantern Road");
  });

  it("refuses to create a blank Oracle session while offline and retains the form", async () => {
    const previous = Object.getOwnPropertyDescriptor(navigator, "onLine");
    Object.defineProperty(navigator, "onLine", {
      configurable: true,
      value: false,
    });
    try {
      const start = vi.fn(async () => undefined);
      render(AdventureStart, {
        props: { manager: manager(start), vaultId: "vault-1" },
      });

      await fillForm();
      await fireEvent.click(
        screen.getByRole("button", { name: "Start adventure" }),
      );

      expect(start).not.toHaveBeenCalled();
      expect(screen.getByRole("alert").textContent).toMatch(/internet/i);
      expect(
        (screen.getByLabelText("Premise") as HTMLTextAreaElement).value,
      ).toContain("A lantern has gone dark");
    } finally {
      if (previous) {
        Object.defineProperty(navigator, "onLine", previous);
      } else {
        Reflect.deleteProperty(navigator, "onLine");
      }
    }
  });

  it("survives being torn down and remounted, given the same bound values", async () => {
    // Simulates what actually happens in AdventureSurface.svelte: a failed
    // start briefly creates then archives a session, which unmounts and
    // remounts this component. The parent holds the real state via
    // bind:title etc.; here we just confirm a fresh instance seeded with
    // the prior draft renders it back out rather than defaulting to empty.
    const start = vi.fn(async () => undefined);
    const { unmount } = render(AdventureStart, {
      props: {
        manager: manager(start),
        vaultId: "vault-1",
        title: "The Lantern Road",
        premise: "A lantern has gone dark at the edge of town.",
        characterName: "Mara",
      },
    });
    unmount();

    render(AdventureStart, {
      props: {
        manager: manager(start),
        vaultId: "vault-1",
        title: "The Lantern Road",
        premise: "A lantern has gone dark at the edge of town.",
        characterName: "Mara",
      },
    });

    expect(
      (screen.getByLabelText("Adventure title") as HTMLInputElement).value,
    ).toBe("The Lantern Road");
  });

  it("clears a retained character when it disappears from the available choices", async () => {
    const start = vi.fn(async () => undefined);
    const { rerender } = render(AdventureStart, {
      props: {
        manager: manager(start),
        vaultId: "vault-1",
        selectedCharacterId: "secret",
        characterName: "Secret heir",
        characterDescription: "The hidden heir.",
        characters: [{ id: "secret", name: "Secret heir" }],
      },
    });

    await rerender({ characters: [] });

    await waitFor(() => {
      expect(
        (screen.getByLabelText("Player character") as HTMLInputElement).value,
      ).toBe("");
      expect(
        (
          screen.getByLabelText(
            "Character description (optional)",
          ) as HTMLTextAreaElement
        ).value,
      ).toBe("");
    });

    await fireEvent.input(screen.getByLabelText("Adventure title"), {
      target: { value: "The Lantern Road" },
    });
    await fireEvent.input(screen.getByLabelText("Premise"), {
      target: { value: "A lantern has gone dark." },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );

    expect(start).not.toHaveBeenCalled();
  });

  it("keeps the draft and shows fixed copy when the opening fails with a typed cause", async () => {
    const m = manager(async () => undefined);
    m.start = vi.fn(async () => {
      m.errorMessage = "QuotaExceededError: PRIVATE_SENTINEL";
      m.errorCause = "storage-full";
    });
    render(AdventureStart, { props: { manager: m, vaultId: "vault-1" } });
    await fillForm();
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );
    const alert = screen.getByRole("alert").textContent ?? "";
    expect(alert).toMatch(/storage is full/i);
    expect(alert).not.toContain("PRIVATE_SENTINEL");
    expect(
      (screen.getByLabelText("Adventure title") as HTMLInputElement).value,
    ).toBe("The Lantern Road");
  });

  it("keeps the draft and a rumour handoff when no opening was committed", async () => {
    // e.g. connectivity dropped or control could not be acquired: start()
    // resolves with neither an error nor an opening.
    const m = manager(async () => undefined);
    m.start = vi.fn(async () => {
      m.session = { turns: [], pendingRoll: null };
    });
    const onScenarioStarted = vi.fn();
    render(AdventureStart, {
      props: {
        manager: m,
        vaultId: "vault-1",
        scenarioSeed: {
          id: "scenario-1",
          playerVisible: { rumour: "A rumour", lead: "A lead" },
        } as any,
        onScenarioStarted,
      },
    });
    await fillForm();
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );
    expect(onScenarioStarted).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toMatch(/opening scene/i);
    expect(
      (screen.getByLabelText("Adventure title") as HTMLInputElement).value,
    ).toBe("The Lantern Road");
  });

  it("counts a pending opening roll as a committed opening", async () => {
    const m = manager(async () => undefined);
    m.start = vi.fn(async () => {
      m.session = { turns: [], pendingRoll: { id: "roll-1" } };
    });
    render(AdventureStart, { props: { manager: m, vaultId: "vault-1" } });
    await fillForm();
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );
    expect(
      (screen.getByLabelText("Adventure title") as HTMLInputElement).value,
    ).toBe("");
  });

  it("does not start while AI Disabled is on, and keeps the form", async () => {
    discoveryPolicyStore.aiDisabled = true;
    try {
      const start = vi.fn(async () => undefined);
      render(AdventureStart, {
        props: { manager: manager(start), vaultId: "vault-1" },
      });
      await fillForm();
      await fireEvent.click(
        screen.getByRole("button", { name: "Start adventure" }),
      );
      expect(start).not.toHaveBeenCalled();
      expect(screen.getByRole("alert").textContent).toMatch(/AI Disabled/);
      expect(
        (screen.getByLabelText("Premise") as HTMLTextAreaElement).value,
      ).toContain("A lantern has gone dark");
    } finally {
      discoveryPolicyStore.aiDisabled = false;
    }
  });

  it("passes a chosen Vault character as a player-character source record", async () => {
    const m = manager(async () => undefined);
    const start = committingStart(m);
    m.start = start;
    render(AdventureStart, {
      props: {
        manager: m,
        vaultId: "vault-1",
        title: "The Lantern Road",
        premise: "A lantern has gone dark at the edge of town.",
        selectedCharacterId: "pc-1",
        characters: [{ id: "pc-1", name: "Lira" }],
      },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );
    expect(start).toHaveBeenCalledWith(
      expect.objectContaining({
        playerCharacter: { kind: "canonical", name: "Lira", recordId: "pc-1" },
        sourceRecords: [
          expect.objectContaining({
            recordId: "pc-1",
            role: "player-character",
          }),
        ],
      }),
    );
  });

  it("passes the chosen start scene only with a pinned package", async () => {
    const ref = {
      packageId: "p",
      version: "1.0.0",
      formatVersion: "adventure-json/v1",
      hash: "a".repeat(64),
    };
    for (const sourcePackage of [ref, undefined]) {
      const m = manager(async () => undefined);
      const start = committingStart(m);
      m.start = start;
      const { unmount } = render(AdventureStart, {
        props: {
          manager: m,
          vaultId: "vault-1",
          title: "The Lantern Road",
          premise: "A lantern has gone dark at the edge of town.",
          sourcePackage,
          startSceneId: "scene-x",
        },
      });
      await fireEvent.input(screen.getByLabelText("Player character"), {
        target: { value: "Mara" },
      });
      await fireEvent.click(
        screen.getByRole("button", { name: "Start adventure" }),
      );
      const input = (start.mock.calls[0] as unknown[])[0] as Record<
        string,
        unknown
      >;
      if (sourcePackage) expect(input.startSceneId).toBe("scene-x");
      else expect("startSceneId" in input).toBe(false);
      unmount();
    }
  });

  it("does not start a second adventure while the manager is already starting", async () => {
    const m = manager(vi.fn(async () => undefined));
    m.starting = true;
    render(AdventureStart, { props: { manager: m, vaultId: "vault-1" } });
    await fillForm();
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );
    expect(m.start).not.toHaveBeenCalled();
  });

  it("renders Prepared adventure seed preview and cancel button for manual scenario seeds", async () => {
    const m = manager(async () => undefined);
    const mockSeed: any = {
      id: "manual-seed-1",
      origin: { kind: "manual", manualId: "manual-seed-1" },
      playerVisible: {
        rumour: "A strange obelisk rises from the sand.",
        lead: "Investigate before the sandstorm.",
        source: "The Obsidian Monolith",
      },
      gmOnly: { truth: "An alien engine hums inside." },
    };
    const onCancelScenario = vi.fn();

    render(AdventureStart, {
      props: {
        manager: m,
        vaultId: "vault-1",
        title: "The Obsidian Monolith",
        premise: "A strange obelisk rises from the sand.",
        scenarioSeed: mockSeed,
        onCancelScenario,
      },
    });

    expect(screen.getByText("Prepared adventure seed")).toBeTruthy();
    expect(
      screen.getByText("A strange obelisk rises from the sand."),
    ).toBeTruthy();
    expect(
      screen.getByText(/Objective:\s*Investigate before the sandstorm\./),
    ).toBeTruthy();

    const cancelButton = screen.getByTestId("cancel-rumour-start");
    expect(cancelButton.textContent?.trim()).toBe("Cancel prepared adventure");
    await fireEvent.click(cancelButton);
    expect(onCancelScenario).toHaveBeenCalledTimes(1);
  });

  it("starts a converted package from reactive AdventureStartDraft $state without DataCloneError (#4983)", async () => {
    const draft = new AdventureStartDraft();
    const pkg = {
      id: "starliner-cook",
      version: "1.0.0",
      formatVersion: "adventure-json/v1",
      title: "Starliner Cook",
      premise: {
        hook: "The galley reactor hums.",
        background: "A freighter drifting off-course.",
      },
    } as unknown as AdventureJsonV1;
    const hash = "a".repeat(64);
    draft.fromPackage(pkg, hash, "scene-galley");

    let createdSession: ReturnType<typeof initialSession> | null = null;
    const start = vi.fn(async (input: unknown) => {
      createdSession = initialSession({
        ...(input as Parameters<typeof initialSession>[0]),
        now: "2026-11-19T08:00:00.000Z",
        idGenerator: () => "id-1",
      });
      m.session = { ...createdSession, turns: [{} as never] };
      return createdSession;
    });
    const m = manager(start);

    render(AdventureStart, {
      props: {
        manager: m,
        vaultId: "vault-1",
        title: draft.title,
        premise: draft.premise,
        sourcePackage: draft.sourcePackage,
        startSceneId: draft.startSceneId,
      },
    });

    await fireEvent.input(screen.getByLabelText("Player character"), {
      target: { value: "Starliner Cook" },
    });
    await fireEvent.input(screen.getByLabelText(/Character description/i), {
      target: { value: "Space man engineer" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );

    expect(start).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(createdSession).not.toBeNull();
    expect(createdSession!.sourcePackage).toEqual({
      packageId: "starliner-cook",
      version: "1.0.0",
      formatVersion: "adventure-json/v1",
      hash,
    });
    // Verify the passed ref can also be natively structuredClone'd (no Svelte Proxy).
    const passedInput = (start.mock.calls[0] as unknown[])[0] as {
      sourcePackage: unknown;
      startSceneId: string;
    };
    expect(() => structuredClone(passedInput.sourcePackage)).not.toThrow();
    expect(passedInput.startSceneId).toBe("scene-galley");
  });

  it("shows a privacy-safe package error and preserves choices when package validation fails", async () => {
    const start = vi.fn(async () => {
      throw new Error("invalid-adventure-package");
    });
    const m = manager(start);
    render(AdventureStart, {
      props: {
        manager: m,
        vaultId: "vault-1",
        title: "Starliner Cook",
        premise: "The galley reactor hums.",
        sourcePackage: {
          packageId: "secret-pkg-id",
          version: "1.0.0",
          formatVersion: "adventure-json/v1",
          hash: "bad-hash",
        },
      },
    });

    await fireEvent.input(screen.getByLabelText("Player character"), {
      target: { value: "Starliner Cook" },
    });
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toMatch(/package reference is invalid/i);
    expect(alert.textContent).not.toContain("secret-pkg-id");
    expect(alert.textContent).not.toContain("bad-hash");
    expect(alert.textContent).not.toMatch(/too long/i);
    expect(
      (screen.getByLabelText("Player character") as HTMLInputElement).value,
    ).toBe("Starliner Cook");
  });

  it("says what is sent to the AI before the player starts", () => {
    render(AdventureStart, {
      props: { manager: manager(async () => undefined), vaultId: "vault-1" },
    });
    const notice = screen.getByTestId("adventure-ai-disclosure").textContent;
    expect(notice).toContain("Google's Gemini API");
    expect(notice).toContain("GM notes");
  });

  it("offers Cancel only while starting, and keeps the setup", async () => {
    let reject!: (cause: unknown) => void;
    const m = manager(
      () => new Promise((_resolve, fail) => (reject = fail)),
    ) as any;
    m.cancelStart = vi.fn(() =>
      reject(Object.assign(new Error("cancelled"), { name: "AbortError" })),
    );
    render(AdventureStart, { props: { manager: m, vaultId: "vault-1" } });
    await fillForm();
    expect(screen.queryByTestId("adventure-start-cancel")).toBeNull();
    await fireEvent.click(
      screen.getByRole("button", { name: "Start adventure" }),
    );
    await fireEvent.click(screen.getByTestId("adventure-start-cancel"));

    expect(m.cancelStart).toHaveBeenCalledOnce();
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Opening cancelled",
    );
    expect(screen.queryByTestId("adventure-start-cancel")).toBeNull();
    expect(
      (screen.getByLabelText("Premise") as HTMLTextAreaElement).value,
    ).toContain("A lantern has gone dark");
  });
});
