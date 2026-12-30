import { describe, expect, it } from "vitest";
import {
  collectHiddenInverseFamilyLinks,
  hasHiddenInverseFamilyLink,
  isHiddenByInverseFamilyLink,
} from "./hidden-family-links";

describe("hidden-family-links", () => {
  it("suppresses the visible inverse family direction between characters (types and aliases)", () => {
    const tobin = {
      id: "tobin",
      type: "character",
      connections: [
        {
          target: "odile",
          type: "parent_of",
          label: "Mother",
          strength: 1,
          hidden: true,
        },
        { target: "odile", type: "knows", label: "Ferryman", strength: 1 },
      ],
    };
    const odile = {
      id: "odile",
      type: "character",
      connections: [
        { target: "tobin", type: "child_of", label: "Daughter", strength: 1 },
        {
          target: "tobin",
          type: "related_to",
          label: "Daughter of Tobin",
          strength: 1,
        },
        { target: "tobin", type: "knows", label: "Deckhand", strength: 1 },
      ],
    };
    const map = { tobin, odile };
    const keys = collectHiddenInverseFamilyLinks([tobin, odile]);

    expect(
      isHiddenByInverseFamilyLink(odile, odile.connections[0], tobin, keys),
    ).toBe(true);
    expect(
      isHiddenByInverseFamilyLink(odile, odile.connections[1], tobin, keys),
    ).toBe(true);
    expect(
      isHiddenByInverseFamilyLink(odile, odile.connections[2], tobin, keys),
    ).toBe(false);

    expect(hasHiddenInverseFamilyLink(odile, odile.connections[0], map)).toBe(
      true,
    );
    expect(hasHiddenInverseFamilyLink(odile, odile.connections[1], map)).toBe(
      true,
    );
    expect(hasHiddenInverseFamilyLink(odile, odile.connections[2], map)).toBe(
      false,
    );
  });

  it("handles symmetric family types and alias-only hidden source links", () => {
    const a = {
      id: "a",
      type: "character",
      connections: [
        {
          target: "b",
          type: "related_to",
          label: "Wife of B",
          strength: 1,
          hidden: true,
        },
      ],
    };
    const b = {
      id: "b",
      type: "character",
      connections: [
        { target: "a", type: "spouse_of", label: "Husband", strength: 1 },
      ],
    };
    const keys = collectHiddenInverseFamilyLinks([a, b]);

    expect(isHiddenByInverseFamilyLink(b, b.connections[0], a, keys)).toBe(
      true,
    );
    expect(hasHiddenInverseFamilyLink(b, b.connections[0], { a, b })).toBe(
      true,
    );
  });

  it("does not cross-hide non-character entities or unrelated targets", () => {
    const factionA = {
      id: "f-a",
      type: "faction",
      connections: [
        {
          target: "f-b",
          type: "parent_of",
          label: "Parent",
          strength: 1,
          hidden: true,
        },
      ],
    };
    const factionB = {
      id: "f-b",
      type: "faction",
      connections: [
        { target: "f-a", type: "child_of", label: "Subsidiary", strength: 1 },
      ],
    };
    const keys = collectHiddenInverseFamilyLinks([factionA, factionB]);
    expect(keys.size).toBe(0);
    expect(
      isHiddenByInverseFamilyLink(
        factionB,
        factionB.connections[0],
        factionA,
        keys,
      ),
    ).toBe(false);
    expect(
      hasHiddenInverseFamilyLink(factionB, factionB.connections[0], {
        "f-a": factionA,
        "f-b": factionB,
      }),
    ).toBe(false);
  });
});
