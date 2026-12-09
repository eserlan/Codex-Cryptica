import { fireEvent, render, screen, within } from "@testing-library/svelte";
import { describe, expect, it, vi } from "vitest";
import type {
  AdventureJsonV1,
  StoredAdventurePackage,
} from "@codex/adventure-engine";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import sample from "../../../../../static/schemas/adventure-json/examples/minimal.v1.json";
import { AdventurePackageLibrary } from "./adventure-package-library.svelte.js";
import ApprovedAdventurePackages from "./ApprovedAdventurePackages.svelte";

function fixture(name: string): AdventureJsonV1 {
  return JSON.parse(
    readFileSync(
      resolve(
        process.cwd(),
        `../../fixtures/adventures/${name}/adventure.v1.json`,
      ),
      "utf8",
    ),
  );
}

function setup(pkg: AdventureJsonV1 = sample as AdventureJsonV1) {
  const open = vi.fn(async () => {});
  const library = new AdventurePackageLibrary({
    getVaultId: () => "vault-1",
    isReady: () => true,
    isGuest: () => false,
    listPackages: async (): Promise<StoredAdventurePackage[]> => [],
    listSessions: async () => ({ effectiveActiveId: null, entries: [] }),
    open,
    resumeArchived: open,
    removeApproved: async (_vaultId, hash) => ({
      status: "removed",
      hash,
      path: hash,
    }),
  });
  const hash = "a".repeat(64);
  library.packages = [
    {
      hash,
      path: "package.json",
      originFormat: "adventure-json/v1",
      package: pkg,
    },
  ];
  const onStart = vi.fn();
  return { library, hash, onStart, open };
}

describe("approved adventure packages", () => {
  it("starts a new session with the exact approved package and hash", async () => {
    const { library, hash, onStart } = setup();
    render(ApprovedAdventurePackages, { library, onStart });
    await fireEvent.click(
      screen.getByRole("button", { name: "Start new session" }),
    );
    expect(onStart).toHaveBeenCalledWith(library.packages[0].package, hash);
    expect(screen.queryByRole("button", { name: /Resume/ })).toBeNull();
  });

  it("offers creature entries only when encounters reference actors", async () => {
    const none = setup();
    const view = render(ApprovedAdventurePackages, {
      library: none.library,
      onStart: none.onStart,
    });
    expect(
      screen.queryByRole("button", { name: "Create creature entries" }),
    ).toBeNull();
    view.unmount();
    const withActors = setup(fixture("reference-one-shot"));
    render(ApprovedAdventurePackages, {
      library: withActors.library,
      onStart: withActors.onStart,
    });
    expect(
      screen.getByRole("button", { name: "Create creature entries" }),
    ).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("omits the creature import action for unknown encounter actor IDs", () => {
    const reference = fixture("reference-one-shot");
    const packageWithUnknownActors = {
      ...reference,
      encounters: reference.encounters.map((encounter) => ({
        ...encounter,
        actorIds: ["missing-actor"],
      })),
    } as AdventureJsonV1;
    const { library, onStart } = setup(packageWithUnknownActors);
    render(ApprovedAdventurePackages, { library, onStart });
    expect(
      screen.queryByRole("button", { name: "Create creature entries" }),
    ).toBeNull();
  });

  it("resumes the latest pinned session", async () => {
    const { library, hash, onStart, open } = setup();
    library.pinnedByHash = new Map([
      [
        hash,
        [
          {
            id: "session-1",
            title: "At the mill",
            status: "active",
            loadCondition: "normal",
          },
        ],
      ],
    ]);
    render(ApprovedAdventurePackages, { library, onStart });
    await fireEvent.click(
      screen.getByRole("button", { name: "Resume (At the mill)" }),
    );
    expect(open).toHaveBeenCalledWith("vault-1", "session-1");
  });

  it("hides an empty library and displays resume failures", () => {
    const { library, onStart } = setup();
    library.resumeError = "Unable to open the session.";
    const view = render(ApprovedAdventurePackages, { library, onStart });
    expect(screen.getByRole("alert").textContent).toBe(
      "Unable to open the session.",
    );
    view.unmount();
    library.packages = [];
    render(ApprovedAdventurePackages, { library, onStart });
    expect(screen.queryByTestId("approved-adventure-packages")).toBeNull();
  });

  describe("package card", () => {
    it.each(["reference-one-shot", "mystery"])(
      "shows safe details and no spoilers for %s",
      (name) => {
        const pkg = fixture(name);
        const { library, onStart } = setup(pkg);
        const { container } = render(ApprovedAdventurePackages, {
          library,
          onStart,
        });
        const html = container.innerHTML;
        expect(html).toContain(pkg.title);
        expect(html).toContain(pkg.system?.name ?? "");
        expect(html).toContain("2–5 players");
        expect(html).toContain(pkg.source.license);
        expect(html).toContain(pkg.premise.hook);
        const hidden = [
          pkg.premise.background,
          ...pkg.scenes.flatMap((s) => [s.title, s.summary]),
          ...pkg.endings.flatMap((e) => [e.title, e.description]),
          ...pkg.secrets.map((s) => s.text),
          ...[
            ...pkg.locations,
            ...pkg.actors,
            ...pkg.items,
            ...pkg.encounters,
            ...pkg.clues,
          ]
            .filter((e) => e.visibility === "gm-only")
            .flatMap((e) => {
              const r = e as Record<string, unknown>;
              return [r.name, r.title, r.summary, r.description, r.text];
            }),
        ].filter((t): t is string => typeof t === "string" && t.length > 0);
        for (const text of hidden) {
          expect(html.includes(text.replace(/&/g, "&amp;"))).toBe(false);
          expect(html.includes(text)).toBe(false);
        }
        expect(screen.queryByRole("radiogroup")).toBeNull();
        expect(screen.queryAllByRole("radio")).toHaveLength(0);
      },
    );

    it("labels one-sided target-party bounds as minimums or maximums", () => {
      const base = fixture("reference-one-shot");
      const { library, onStart } = setup({
        ...base,
        system: {
          name: base.system?.name ?? "Test system",
          targetParty: { sizeMin: 4, levelMin: 2 },
        },
      });
      const { container, unmount } = render(ApprovedAdventurePackages, {
        library,
        onStart,
      });
      expect(container.textContent).toContain("4+ players · Level 2+");
      unmount();

      const upperBoundPackage = {
        ...base,
        system: {
          name: base.system?.name ?? "Test system",
          targetParty: { sizeMax: 4, levelMax: 5 },
        },
      };
      const upperBound = setup(upperBoundPackage);
      const upperView = render(ApprovedAdventurePackages, {
        library: upperBound.library,
        onStart: upperBound.onStart,
      });
      expect(upperView.container.textContent).toContain(
        "Up to 4 players · Up to Level 5",
      );
    });

    it("calls onStart with two arguments for a single start", async () => {
      const pkg = fixture("mystery");
      const { library, hash, onStart } = setup(pkg);
      render(ApprovedAdventurePackages, { library, onStart });
      await fireEvent.click(
        screen.getByRole("button", { name: "Start new session" }),
      );
      expect(onStart.mock.calls[0]).toEqual([pkg, hash]);
    });

    it("offers a starting-point picker for several starts", async () => {
      const ref = fixture("reference-one-shot");
      const base = {
        epistemicStatus: ref.scenes[0].epistemicStatus,
        sourceRef: ref.scenes[0].sourceRef,
      };
      const pkg = {
        ...ref,
        scenes: [
          ...ref.scenes,
          {
            ...base,
            id: "alt-visible",
            title: "The Lower Dock",
            summary: "Begin among the smugglers.",
            optional: true,
            visibility: "player-visible",
          },
          {
            ...base,
            id: "alt-secret",
            title: "Hidden Vault Title",
            summary: "Hidden vault summary.",
            optional: true,
            visibility: "gm-only",
          },
        ],
      } as AdventureJsonV1;
      const { library, hash, onStart } = setup(pkg);
      const { container } = render(ApprovedAdventurePackages, {
        library,
        onStart,
      });
      const group = screen.getByRole("group", { name: "Starting point" });
      const radios = within(group).getAllByRole("radio") as HTMLInputElement[];
      expect(radios).toHaveLength(3);
      expect(radios[0].checked).toBe(true);
      expect(within(group).getByText("The Lower Dock")).toBeTruthy();
      expect(
        within(group).getByText("Begin among the smugglers."),
      ).toBeTruthy();
      expect(
        screen.getByLabelText("Alternative start (details hidden)"),
      ).toBeTruthy();
      for (const hidden of [
        "Hidden Vault Title",
        "Hidden vault summary.",
        "alt-secret",
      ])
        expect(container.innerHTML).not.toContain(hidden);
      await fireEvent.click(radios[1]);
      await fireEvent.click(
        screen.getByRole("button", { name: "Start new session" }),
      );
      expect(onStart).toHaveBeenCalledWith(pkg, hash, "alt-visible");
    });

    it("pages through large candidate lists while keeping every start selectable", async () => {
      const ref = fixture("reference-one-shot");
      const base = {
        epistemicStatus: ref.scenes[0].epistemicStatus,
        sourceRef: ref.scenes[0].sourceRef,
      };
      const optionalScenes = Array.from({ length: 24 }, (_, index) => ({
        ...base,
        id: `alt-${index}`,
        title: `Alternative ${index}`,
        summary: `Summary ${index}`,
        optional: true,
        visibility: "player-visible" as const,
      }));
      const pkg = {
        ...ref,
        scenes: [...ref.scenes, ...optionalScenes],
      } as AdventureJsonV1;
      const { library, hash, onStart } = setup(pkg);
      render(ApprovedAdventurePackages, { library, onStart });

      expect(screen.getAllByRole("radio")).toHaveLength(20);
      expect(
        screen.getByText("Showing 1–20 of 25 starting points"),
      ).toBeTruthy();
      await fireEvent.click(
        screen.getByRole("button", { name: "Next starts" }),
      );
      const radios = screen.getAllByRole("radio");
      expect(radios).toHaveLength(5);
      await fireEvent.click(radios[4]);
      await fireEvent.click(
        screen.getByRole("button", { name: "Start new session" }),
      );
      expect(onStart).toHaveBeenCalledWith(pkg, hash, "alt-23");
    });

    it("masks optional start scene titles and summaries when marked gm-only in fieldVisibility", () => {
      const ref = fixture("reference-one-shot");
      const base = {
        epistemicStatus: ref.scenes[0].epistemicStatus,
        sourceRef: ref.scenes[0].sourceRef,
      };
      const pkg = {
        ...ref,
        scenes: [
          ...ref.scenes,
          {
            ...base,
            id: "alt-title-hidden",
            title: "Secret Cult Dock",
            summary: "Public shoreline approach.",
            optional: true,
            visibility: "player-visible",
            fieldVisibility: { title: "gm-only" },
          },
          {
            ...base,
            id: "alt-summary-hidden",
            title: "Northern Pier",
            summary: "Secret trapdoor under the planks.",
            optional: true,
            visibility: "player-visible",
            fieldVisibility: { summary: "gm-only" },
          },
          {
            ...base,
            id: "alt-both-hidden",
            title: "Masked Crypt",
            summary: "Masked crypt ambush.",
            optional: true,
            visibility: "player-visible",
            fieldVisibility: { title: "gm-only", summary: "gm-only" },
          },
        ],
      } as AdventureJsonV1;

      const { library, onStart } = setup(pkg);
      const { container } = render(ApprovedAdventurePackages, {
        library,
        onStart,
      });

      const group = screen.getByRole("group", { name: "Starting point" });
      expect(
        within(group).getByText("Alternative start (title hidden)"),
      ).toBeTruthy();
      expect(
        within(group).getByText("Public shoreline approach."),
      ).toBeTruthy();
      expect(within(group).getByText("Northern Pier")).toBeTruthy();
      expect(
        screen.getByLabelText("Alternative start (details hidden)"),
      ).toBeTruthy();
      for (const secretText of [
        "Secret Cult Dock",
        "Secret trapdoor under the planks.",
        "Masked Crypt",
        "Masked crypt ambush.",
      ]) {
        expect(container.innerHTML).not.toContain(secretText);
      }
    });
  });
});
