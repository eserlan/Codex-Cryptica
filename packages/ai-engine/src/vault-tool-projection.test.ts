import { describe, expect, it } from "vitest";
import type {
  VaultToolDependencies,
  VaultToolTemporalApplicability,
} from "./vault-tool-contract";
import {
  isAllowedEntity,
  isHiddenVaultEntity,
  isPlayerVisibleMode,
  projectPlayerSafeContent,
} from "./vault-tool-projection";
import { makeEntity, makeVault } from "./vault-tools.test-fixtures";

describe("vault tool visibility projection", () => {
  it("enforces player-safe visibility and exclusions while supporting authorised reveals", () => {
    const hidden = makeEntity({ visibility: "hidden" });
    const vault = makeVault([hidden]);
    const deps: VaultToolDependencies = {
      vault,
      secrecyPolicy: "player-visible",
    };
    expect(isPlayerVisibleMode(deps)).toBe(true);
    expect(isAllowedEntity(hidden, { vault })).toBe(true);
    expect(isAllowedEntity(hidden, deps)).toBe(false);
    expect(isAllowedEntity(undefined, deps)).toBe(false);
    const authorised = { ...deps, authorizedEntityIds: new Set([hidden.id]) };
    expect(isAllowedEntity(hidden, authorised)).toBe(true);
    expect(
      isAllowedEntity(hidden, {
        ...authorised,
        excludeIds: new Set([hidden.id]),
      }),
    ).toBe(false);
    expect(isHiddenVaultEntity(hidden, vault)).toBe(true);
    expect(isHiddenVaultEntity(hidden, { ...vault, isGuest: true })).toBe(
      false,
    );
    expect(isPlayerVisibleMode({ vault: { ...vault, isGuest: true } })).toBe(
      true,
    );
  });

  it.each<VaultToolTemporalApplicability>([
    "established",
    "historical",
    "future",
    "uncertain",
    "contradictory",
  ])(
    "filters %s records using the supplied temporal policy",
    (applicability) => {
      const entity = makeEntity({
        title: "Battle",
        type: "event",
        content: "Sensitive prose",
      });
      const deps: VaultToolDependencies = {
        vault: makeVault([entity]),
        secrecyPolicy: "player-visible",
        temporalPolicy: {
          cacheKey: "period",
          classifyEntity: () => applicability,
          formatEntityDate: () => " Year 12 ",
        },
      };
      expect(isAllowedEntity(entity, deps)).toBe(
        ["established", "historical"].includes(applicability),
      );
      expect(projectPlayerSafeContent(entity, deps, 240)).toBe(
        `[Period applicability: ${applicability}] Battle (event, Year 12).`,
      );
    },
  );

  it("removes hidden links and lore before bounding visible prose", () => {
    const hidden = makeEntity({ id: "hidden", visibility: "hidden" });
    const entity = makeEntity({
      content: "Public [[hidden|Forbidden name]] words.",
      lore: "Secret lore",
    });
    const deps: VaultToolDependencies = {
      vault: makeVault([entity, hidden]),
      secrecyPolicy: "player-visible",
    };
    const content = projectPlayerSafeContent(entity, deps, 240);
    expect(content).toContain("Public");
    expect(content).not.toMatch(/Forbidden|hidden|Secret/);
    expect(
      projectPlayerSafeContent({ ...entity, content: "abcdefghijk" }, deps, 5, {
        ellipsis: false,
      }),
    ).toBe("abcde");
    expect(
      projectPlayerSafeContent(makeEntity({ content: undefined }), deps, 240),
    ).toBe("");
  });

  it("finds reference definitions past the indexing prefix and redacts incomplete links at the bound", () => {
    const hidden = makeEntity({ id: "hidden", visibility: "hidden" });
    const entity = makeEntity({
      content: `[Secret][ref]\n${"padding ".repeat(20)}\n[ref]: hidden`,
    });
    const deps: VaultToolDependencies = {
      vault: makeVault([entity, hidden]),
      secrecyPolicy: "player-visible",
    };
    expect(
      projectPlayerSafeContent(entity, deps, 240, { preSanitizeLimit: 20 }),
    ).not.toContain("Secret");
    entity.content = `Public [[hidden|Secret]] ${"x".repeat(100)}`;
    expect(
      projectPlayerSafeContent(entity, deps, 240, { preSanitizeLimit: 18 }),
    ).toBe("Public [Redacted]");
  });
});
