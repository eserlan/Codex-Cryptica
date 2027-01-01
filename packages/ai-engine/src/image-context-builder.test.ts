import { describe, expect, it, vi } from "vitest";
import type { VaultMinimal } from "schema";
import {
  buildEntityImageContext,
  stripGmOnlySections,
} from "./image-context-builder";

function makeVault(overrides: Partial<VaultMinimal> = {}): VaultMinimal {
  return {
    id: "vault-1",
    entities: {},
    selectedEntityId: null,
    inboundConnections: {},
    defaultVisibility: "visible",
    isGuest: false,
    ...overrides,
  };
}

describe("buildEntityImageContext", () => {
  it("hydrates target entity directly even when an unrelated 10k-char activeId is open", async () => {
    const bigTavern = "A".repeat(10_500);
    const vault = makeVault({
      selectedEntityId: "ent-copper",
      entities: {
        "ent-copper": {
          id: "ent-copper",
          type: "location",
          title: "The Crooked Copper",
          labels: [],
          aliases: [],
          connections: [],
          content: bigTavern,
          status: "active",
        },
        "ent-matilda": {
          id: "ent-matilda",
          type: "character",
          title: "Matilda Pencarrow",
          labels: [],
          aliases: ["Tilly"],
          connections: [
            { target: "ent-copper", type: "works_at", strength: 1 },
          ],
          content:
            "Coach driver in her thirties with dark curls under a battered broad-brimmed hat, wearing a patched waterproof coat and casting an assessing glance toward the horses and harness.",
          status: "active",
        },
      },
    });

    const ctx = await buildEntityImageContext("ent-matilda", vault);

    expect(ctx.sourceIds[0]).toBe("ent-matilda");
    expect(ctx.hasUsableContext).toBe(true);
    expect(ctx.primarySubjectText).toContain("dark curls");
    expect(ctx.primarySubjectText).toContain("battered broad-brimmed hat");
    expect(ctx.primarySubjectText).toContain("patched waterproof coat");
    expect(ctx.primarySubjectText).toContain("horses and harness");
    expect(ctx.forbiddenNames).toContain("Matilda Pencarrow");
    expect(ctx.forbiddenNames).toContain("Tilly");
    expect(ctx.forbiddenNames).toContain("The Crooked Copper");
    expect(ctx.linkedContextText.length).toBeLessThanOrEqual(4000);
    expect(ctx.groundedFallbackSubject).toContain("dark curls");
    expect(ctx.groundedFallbackSubject).not.toContain("Matilda");
  });

  it("supports unlabelled status=draft MCP entities, lazy hydration, and end-of-note appearance", async () => {
    const fillerBackstory = "Long expedition log entry. ".repeat(480); // > 12,000 chars
    const loadEntityContent = vi.fn(async (id: string) => {
      if (id === "ent-draft") {
        return {
          content: `${fillerBackstory}\n\n## Appearance\nLean courier with a brass prosthetic forearm, cropped silver hair, and a oil-stained canvas satchel.`,
        };
      }
      return {};
    });

    const vault = makeVault({
      loadEntityContent,
      entities: {
        "ent-draft": {
          id: "ent-draft",
          type: "character",
          title: "Kestrel Nine",
          labels: [],
          aliases: [],
          connections: [],
          content: "",
          status: "draft",
        },
      },
    });

    const ctx = await buildEntityImageContext("ent-draft", vault);

    expect(loadEntityContent).toHaveBeenCalledWith("ent-draft");
    expect(ctx.hasUsableContext).toBe(true);
    expect(ctx.primarySubjectText).toContain("brass prosthetic forearm");
    expect(ctx.primarySubjectText).toContain("cropped silver hair");
    expect(ctx.groundedFallbackSubject).toContain("brass prosthetic forearm");
  });

  it.each([{ hidden: true }, { gmOnly: true }])(
    "prioritizes look-defining 1-hop public neighbours within 4000 chars and drops hidden connections (%j)",
    async (flag) => {
      const vault = makeVault({
        entities: {
          "ent-hero": {
            id: "ent-hero",
            type: "character",
            title: "Rowan Vale",
            labels: [],
            aliases: [],
            connections: [
              {
                target: "ent-secret-cult",
                type: "spy_for",
                strength: 1,
                ...flag,
              },
              { target: "ent-friend", type: "ally", strength: 1 },
              { target: "ent-faction", type: "member_of", strength: 1 },
            ],
            content: "Weather-beaten road warden in grey wool.",
            status: "active",
          },
          "ent-friend": {
            id: "ent-friend",
            type: "character",
            title: "Bram",
            labels: [],
            aliases: [],
            connections: [],
            content: "Bram note ".repeat(400),
            status: "active",
          },
          "ent-faction": {
            id: "ent-faction",
            type: "faction",
            title: "Lantern Guild",
            labels: [],
            aliases: [],
            connections: [],
            content: "Brass storm-lantern insignia on waxed slate cloaks.",
            status: "active",
          },
          "ent-secret-cult": {
            id: "ent-secret-cult",
            type: "faction",
            title: "Obsidian Choir",
            labels: [],
            aliases: [],
            connections: [],
            content: "Secret blood ritualists.",
            status: "active",
          },
        },
      });

      const ctx = await buildEntityImageContext("ent-hero", vault);

      expect(ctx.sourceIds).toEqual(["ent-hero", "ent-faction", "ent-friend"]);
      expect(ctx.linkedContextText).toContain("Lantern Guild");
      expect(ctx.linkedContextText).not.toContain("Obsidian Choir");
      expect(ctx.linkedContextText.length).toBeLessThanOrEqual(4000);
      expect(ctx.omittedSecretTokens).toContain("Obsidian Choir");
    },
  );

  it("excludes entity.lore and GM-only markdown sections by default and collects in-memory secret tokens", async () => {
    const vault = makeVault({
      entities: {
        "ent-matilda": {
          id: "ent-matilda",
          type: "character",
          title: "Matilda Pencarrow",
          labels: ["hidden", "veteran"],
          aliases: [],
          connections: [],
          content: [
            "Coach driver in her thirties with dark curls and a patched waterproof coat.",
            "",
            "<!-- gm-only -->",
            "Carries a silver-bladed Assassin Stiletto inside her coat lining.",
            "<!-- /gm-only -->",
            "",
            "## Secrets",
            "Actually works for the Midnight Syndicate.",
          ].join("\n"),
          lore: "GM-only: Possesses the Cursed Amber Signet.",
          status: "active",
        },
      },
    });

    const publicCtx = await buildEntityImageContext("ent-matilda", vault);
    expect(publicCtx.primarySubjectText).toContain("dark curls");
    expect(publicCtx.primarySubjectText).not.toContain("Assassin Stiletto");
    expect(publicCtx.primarySubjectText).not.toContain("Midnight Syndicate");
    expect(publicCtx.primarySubjectText).not.toContain("Cursed Amber Signet");
    expect(publicCtx.labels).toEqual(["veteran"]);
    expect(publicCtx.omittedSecretTokens).toEqual(
      expect.arrayContaining([
        "Assassin Stiletto",
        "Midnight Syndicate",
        "Cursed Amber Signet",
      ]),
    );
    // Common public word "coat" must not be flagged as a secret token.
    expect(publicCtx.omittedSecretTokens).not.toContain("coat");

    const gmCtx = await buildEntityImageContext("ent-matilda", vault, {
      includeGmLore: true,
    });
    expect(gmCtx.primarySubjectText).toContain("Cursed Amber Signet");
  });

  it("redacts hidden guest links and ignores includeGmLore in guest mode", async () => {
    const vault = makeVault({
      isGuest: true,
      defaultVisibility: "visible",
      entities: {
        "ent-public": {
          id: "ent-public",
          type: "character",
          title: "Gideon",
          labels: ["visible"],
          aliases: [],
          connections: [{ target: "ent-gm-npc", type: "knows", strength: 1 }],
          content:
            "Tall watchman with a scarred brow who reports to [Shadow Broker](/entity/ent-gm-npc).",
          lore: "Secret guest-hidden lore with Crimson Key.",
          status: "active",
        },
        "ent-gm-npc": {
          id: "ent-gm-npc",
          type: "character",
          title: "Shadow Broker",
          labels: ["hidden"],
          aliases: [],
          connections: [],
          content: "Hidden mastermind.",
          status: "active",
        },
      },
    });

    const ctx = await buildEntityImageContext("ent-public", vault, {
      includeGmLore: true,
    });

    expect(ctx.primarySubjectText).toContain("scarred brow");
    expect(ctx.primarySubjectText).not.toContain("Shadow Broker");
    expect(ctx.primarySubjectText).not.toContain("Crimson Key");
    expect(ctx.gmBackgroundText).toBeUndefined();
    expect(ctx.sourceIds).toEqual(["ent-public"]);
  });

  it.each([{ hidden: true }, { gmOnly: true }])(
    "guards secret names and phrases without banning ordinary words (%j)",
    async (flag) => {
      const vault = makeVault({
        entities: {
          "ent-innkeeper": {
            id: "ent-innkeeper",
            type: "character",
            title: "Agatha Whitcombe",
            labels: [],
            aliases: [],
            connections: [
              { target: "ent-hidden", type: "serves", strength: 1, ...flag },
            ],
            content: "A coaching innkeeper with iron-grey hair.",
            lore: "She lets the woman in the brown shawl leave by the window. Pays Vexatra in silver.",
            status: "active",
          },
          "ent-hidden": {
            id: "ent-hidden",
            type: "character",
            title: "Whisper",
            labels: ["hidden"],
            aliases: [],
            connections: [],
            content: "",
            status: "active",
          },
        },
      });

      const { omittedSecretTokens, gmBackgroundText, primarySubjectText } =
        await buildEntityImageContext("ent-innkeeper", vault);

      expect(omittedSecretTokens).toEqual(
        expect.arrayContaining(["Vexatra", "Whisper"]),
      );
      expect(gmBackgroundText).toContain("brown shawl");
      expect(gmBackgroundText).not.toContain("Whisper");
      expect(primarySubjectText).not.toContain("brown shawl");
      for (const word of ["woman", "brown", "window", "silver", "leave"]) {
        expect(omittedSecretTokens).not.toContain(word);
      }
    },
  );

  it("reads structured GM notes and phrase titles without mistaking them for names", async () => {
    const vault = makeVault({
      entities: {
        "ent-load": {
          id: "ent-load",
          type: "event",
          title: "One Load, Two Receipts",
          labels: [],
          aliases: [],
          connections: [],
          content: "Two buyers arrive to collect the same load of oats.",
          lore: "## What Happened\n- The first receipt is genuine.\n- Wagon driver was paid by Vexatra.",
          status: "active",
        },
      },
    });

    const ctx = await buildEntityImageContext("ent-load", vault);

    expect(ctx.groundedFallbackSubject).toContain(
      "Two buyers arrive to collect the same load of oats",
    );
    expect(ctx.omittedSecretTokens).toContain("Vexatra");
    expect(ctx.omittedSecretTokens).not.toContain("Wagon");
    expect(ctx.omittedSecretTokens).not.toContain("Happened");
  });

  it("gives an encounter saved as a note its cast, place, and GM stakes", async () => {
    const linked = (
      id: string,
      type: string,
      title: string,
      content: string,
    ) => ({
      id,
      type,
      title,
      labels: [],
      aliases: [],
      connections: [],
      content,
      status: "active" as const,
    });
    const vault = makeVault({
      entities: {
        "ent-load": {
          ...linked(
            "ent-load",
            "note",
            "One Load, Two Receipts",
            "Two buyers arrive to collect the same load of oats. An optional, system-neutral social encounter. No outcome is predetermined.",
          ),
          lore: "The carter sold the oats twice.",
          connections: [
            { target: "ent-guild", type: "involves", strength: 1 },
            { target: "ent-inn", type: "located_at", strength: 1 },
            { target: "ent-carter", type: "involves", strength: 1 },
          ],
        },
        "ent-guild": linked(
          "ent-guild",
          "faction",
          "Oat Guild",
          "Grain sellers.",
        ),
        "ent-inn": linked(
          "ent-inn",
          "location",
          "Crooked Copper",
          "A weather-darkened stone inn.",
        ),
        "ent-carter": linked(
          "ent-carter",
          "character",
          "Brannoc",
          `${"He hauls freight between towns. ".repeat(200)}\n\n## Appearance\nA half-orc with olive-grey skin and a rust-brown coat.`,
        ),
      },
    });

    const ctx = await buildEntityImageContext("ent-load", vault);

    expect(ctx.categoryId).toBe("encounter");
    expect(ctx.sourceIds).toEqual([
      "ent-load",
      "ent-carter",
      "ent-inn",
      "ent-guild",
    ]);
    expect(ctx.linkedContextText).toContain("olive-grey skin");
    expect(ctx.linkedContextText).toContain("weather-darkened stone inn");
    expect(ctx.gmBackgroundText).toContain("sold the oats twice");
    expect(ctx.groundedFallbackSubject).toBe(
      "Two buyers arrive to collect the same load of oats.",
    );

    const guest = await buildEntityImageContext("ent-load", {
      ...vault,
      isGuest: true,
      defaultVisibility: "visible",
    });
    expect(guest.categoryId).toBe("encounter");
    expect(guest.gmBackgroundText).toBeUndefined();
  });

  it("guards a secret name that only appears in a GM heading", async () => {
    const vault = makeVault({
      entities: {
        "ent-fair": {
          id: "ent-fair",
          type: "event",
          title: "Harvest Fair",
          labels: [],
          aliases: [],
          connections: [],
          content: "An optional, system-neutral social encounter.",
          lore: "## Vexatra\nShe pays the buyers.\n\n## The Two Buyers\nBoth are honest.\n\n## Participants\nNobody else.",
          status: "active",
        },
      },
    });

    const ctx = await buildEntityImageContext("ent-fair", vault);

    expect(ctx.omittedSecretTokens).toContain("Vexatra");
    expect(ctx.omittedSecretTokens).not.toContain("Buyers");
    expect(ctx.omittedSecretTokens).not.toContain("Participants");
    // Nothing but notes about play: name the kind of thing instead.
    expect(ctx.groundedFallbackSubject).toBe("a event");
  });

  it("guards every secret name in long GM notes", async () => {
    const names = Array.from(
      { length: 80 },
      (_, i) =>
        `Zor${String.fromCharCode(97 + (i % 26))}${String.fromCharCode(97 + Math.floor(i / 26))}eth`,
    );
    const vault = makeVault({
      entities: {
        "ent-long": {
          id: "ent-long",
          type: "event",
          title: "Harvest Fair",
          labels: [],
          aliases: [],
          connections: [],
          content: "Stalls line the green.",
          lore: names.map((name) => `## ${name}`).join("\n"),
          status: "active",
        },
      },
    });

    const ctx = await buildEntityImageContext("ent-long", vault);

    expect(ctx.omittedSecretTokens).toEqual(expect.arrayContaining(names));
  });

  it("marks empty or GM-only-content entities as hasUsableContext=false", async () => {
    const vault = makeVault({
      entities: {
        "ent-secret-only": {
          id: "ent-secret-only",
          type: "character",
          title: "Whisper",
          labels: [],
          aliases: [],
          connections: [],
          content: "## GM Notes\nOnly the GM knows what she wears.",
          lore: "Wears a velvet mask.",
          status: "active",
        },
      },
    });

    const ctx = await buildEntityImageContext("ent-secret-only", vault);
    expect(ctx.hasUsableContext).toBe(false);
    expect(ctx.gmBackgroundText).toContain("velvet mask");
    expect(stripGmOnlySections(vault.entities["ent-secret-only"].content)).toBe(
      "",
    );
  });
});
