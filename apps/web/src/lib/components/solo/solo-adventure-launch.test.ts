import { describe, expect, it, vi } from "vitest";
import {
  computeAdventureJsonHash,
  type AdventureJsonV1,
} from "@codex/adventure-engine";
import referenceRaw from "../../../../static/schemas/adventure-json/examples/reference-one-shot.v1.json";
import minimalRaw from "../../../../static/schemas/adventure-json/examples/minimal.v1.json";
import type { SoloSavedAdventureItem } from "./solo-adventure-saves.js";
import {
  buildPremiseStarterSeed,
  buildSoloPendingLaunchUrl,
  buildSoloPublishedLaunchUrl,
  fetchPublishedAdventurePackage,
  findMatchingSavedPackageRun,
  parseSoloLaunchIntent,
  projectSpoilerSafePackageCard,
  validateIncomingAdventurePackage,
} from "./solo-adventure-launch.js";

function makeSavedPackageItem(
  packageId: string,
  hash: string,
  id = "sess-pkg-1",
): SoloSavedAdventureItem {
  return {
    vaultId: "vault-pkg-1",
    isLastPlayed: false,
    entry: {
      id,
      title: "The Last Grind",
      status: "active",
      loadCondition: "normal",
      sourcePackage: {
        formatVersion: "adventure-json/v1",
        packageId,
        version: "1.0.0",
        hash,
      },
    },
  };
}

describe("solo-adventure-launch", () => {
  it("accepts only allowlisted launch intents and rejects payloads or credentials in URLs", () => {
    expect(
      parseSoloLaunchIntent(new URLSearchParams({ launch: "pending" })),
    ).toEqual({
      kind: "pending",
    });
    expect(
      parseSoloLaunchIntent(
        new URLSearchParams({ published: "the-last-grind" }),
      ),
    ).toEqual({ kind: "published", packageId: "the-last-grind" });

    expect(
      parseSoloLaunchIntent(new URLSearchParams({ launch: "unknown" }))?.kind,
    ).toBe("invalid");
    expect(
      parseSoloLaunchIntent(new URLSearchParams({ published: "evil-mod" }))
        ?.kind,
    ).toBe("invalid");

    for (const forbidden of [
      "payload",
      "pkg",
      "apiKey",
      "api_key",
      "api-key",
      "access_token",
      "authorization",
      "gemini_api_key",
      "token",
      "secret",
      "redirect",
      "state",
      "utm_source",
      "data",
      "debug",
    ]) {
      const parsed = parseSoloLaunchIntent(
        new URLSearchParams({ [forbidden]: "super-secret-value-123" }),
      );
      expect(parsed?.kind).toBe("invalid");
      expect(JSON.stringify(parsed)).not.toContain("super-secret-value-123");
    }

    // Allowed session identity keys without launch/published return null (no launch intent)
    expect(
      parseSoloLaunchIntent(
        new URLSearchParams({ vault: "vault-1", session: "sess-1" }),
      ),
    ).toBeNull();

    expect(buildSoloPendingLaunchUrl("/codex/")).toBe(
      "/codex/play/solo?launch=pending",
    );
    expect(buildSoloPublishedLaunchUrl("/codex", "the-last-grind")).toBe(
      "/codex/play/solo?published=the-last-grind",
    );
    expect(() => buildSoloPublishedLaunchUrl("", "unlisted")).toThrow();
  });

  it("validates real static Adventure JSON v1 packages and strips GM-only content from cards", () => {
    const refValidated = validateIncomingAdventurePackage(referenceRaw);
    expect(refValidated.ok).toBe(true);
    if (!refValidated.ok) return;
    expect(refValidated.card.kind).toBe("package");
    expect(refValidated.card.title).toBe("The Last Grind");
    expect(refValidated.entrySceneId).toBeTruthy();
    const secretText = refValidated.pkg.secrets[0]?.text;
    if (secretText) {
      expect(JSON.stringify(refValidated.card)).not.toContain(secretText);
    }

    const minValidated = validateIncomingAdventurePackage(minimalRaw);
    expect(minValidated.ok).toBe(true);

    // Strip any leaked GM secret phrase from teaser/title in card projection
    const leakyPkg: AdventureJsonV1 = {
      ...(minimalRaw as unknown as AdventureJsonV1),
      title: "Secret Cult Plot",
      premise: {
        background: "Harbor intrigue.",
        hook: "Stop the Secret Cult Plot before midnight.",
      },
      secrets: [
        {
          id: "sec-1",
          text: "Secret Cult Plot",
          epistemicStatus: "explicit",
        },
      ],
    };
    const safeCard = projectSpoilerSafePackageCard(leakyPkg);
    expect(safeCard.title).toBe("Prepared adventure");
    expect(safeCard.teaser).toBe("Harbor intrigue.");
    expect(JSON.stringify(safeCard)).not.toContain("Secret Cult Plot");

    // Strip GM-only location names and fieldVisibility-hidden location descriptions
    const leakyLocationPkg: AdventureJsonV1 = {
      ...(minimalRaw as unknown as AdventureJsonV1),
      premise: {
        background: "A quiet mountain road.",
        hook: "Find the Hidden Vault of Ash before the storm.",
      },
      locations: [
        {
          id: "loc-secret",
          name: "Hidden Vault of Ash",
          description: "Beneath the chapel floor lies a sealed obsidian door.",
          visibility: "gm-only",
          fieldVisibility: { description: "gm-only" },
        },
      ],
    };
    const safeLocCard = projectSpoilerSafePackageCard(leakyLocationPkg);
    expect(safeLocCard.teaser).toBe("A quiet mountain road.");
    expect(JSON.stringify(safeLocCard)).not.toContain("Hidden Vault of Ash");

    // Strip short (<4 char) GM-only actor names via word-boundary match without blocking superstrings
    const shortTermPkg: AdventureJsonV1 = {
      ...(minimalRaw as unknown as AdventureJsonV1),
      title: "Hunt for Vex",
      premise: {
        background: "A vexing mist settles over the ridge.",
        hook: "Track down Vex before the ferry sails.",
      },
      actors: [
        {
          id: "act-vex",
          name: "Vex",
          visibility: "gm-only",
        } as unknown as AdventureJsonV1["actors"][number],
      ],
    };
    const safeShortCard = projectSpoilerSafePackageCard(shortTermPkg);
    expect(safeShortCard.title).toBe("Prepared adventure");
    expect(safeShortCard.teaser).toBe("A vexing mist settles over the ridge.");
    expect(JSON.stringify(safeShortCard)).not.toMatch(/\bVex\b/);

    expect(validateIncomingAdventurePackage({ invalid: true }).ok).toBe(false);
    expect(
      validateIncomingAdventurePackage({
        ...(minimalRaw as unknown as AdventureJsonV1),
        scenes: [],
      }).ok,
    ).toBe(false);
  });

  it("distinguishes same-version vs changed-version saved runs", async () => {
    const hashA = await computeAdventureJsonHash(
      minimalRaw as unknown as AdventureJsonV1,
    );
    const hashB = "b".repeat(64);
    const saved = [makeSavedPackageItem("minimal-watchtower", hashA)];

    expect(
      findMatchingSavedPackageRun(saved, "minimal-watchtower", hashA)?.kind,
    ).toBe("same-version");
    expect(
      findMatchingSavedPackageRun(saved, "minimal-watchtower", hashB)?.kind,
    ).toBe("changed-version");
    expect(
      findMatchingSavedPackageRun(saved, "other-package", hashA),
    ).toBeNull();
  });

  it("handles fetch failures cleanly and builds emergent premise starter seeds", async () => {
    const missing = await fetchPublishedAdventurePackage("unknown", "");
    expect(missing.ok).toBe(false);

    const fetchSpy = vi.fn(
      async () => new Response(JSON.stringify(minimalRaw), { status: 200 }),
    );
    const fetchedOk = await fetchPublishedAdventurePackage(
      "minimal-watchtower",
      "/app/",
      fetchSpy,
    );
    expect(fetchedOk.ok).toBe(true);
    expect(fetchSpy).toHaveBeenCalledWith(
      "/app/schemas/adventure-json/examples/minimal.v1.json",
      { referrerPolicy: "no-referrer" },
    );

    const netFail = await fetchPublishedAdventurePackage(
      "the-last-grind",
      "",
      vi.fn(async () => new Response("nope", { status: 503 })),
    );
    expect(netFail.ok).toBe(false);

    const seed = buildPremiseStarterSeed("harbor-watch");
    expect(seed?.title).toBe("Lanterns at Low Tide");
    expect(buildPremiseStarterSeed("nonexistent")).toBeNull();
  });
});
