import { describe, expect, it } from "vitest";
import { stripAdventureEmdashes } from "./adventure-local-renderer";

describe("stripAdventureEmdashes", () => {
  it("turns an aside between two dashes into commas", () => {
    expect(
      stripAdventureEmdashes(
        "Meals can make hunger — and the people who resist her plans — easier to manage.",
      ),
    ).toBe(
      "Meals can make hunger, and the people who resist her plans, easier to manage.",
    );
    expect(stripAdventureEmdashes("The gate—old, but sound—holds.")).toBe(
      "The gate, old, but sound, holds.",
    );
  });

  it("keeps an aside whole when it holds a stop that ends no sentence", () => {
    expect(
      stripAdventureEmdashes("The warning — if it rings! — will wake them."),
    ).toBe("The warning, if it rings!, will wake them.");
    expect(
      stripAdventureEmdashes("The bell — is it cracked? — still rings."),
    ).toBe("The bell, is it cracked?, still rings.");
    expect(
      stripAdventureEmdashes("The relic — St. Orlen's hand — is missing."),
    ).toBe("The relic, St. Orlen's hand, is missing.");
  });

  it("never pairs dashes across sentences or lines", () => {
    expect(stripAdventureEmdashes("Run — now! Hide — there.")).toBe(
      "Run: now! Hide: there.",
    );
    expect(stripAdventureEmdashes("Mill — a ruin\nGate — shut")).toBe(
      "Mill: a ruin\nGate: shut",
    );
  });

  it("keeps a colon for a single dash, also one in each of two sentences", () => {
    expect(stripAdventureEmdashes("One way out — the sluice.")).toBe(
      "One way out: the sluice.",
    );
    expect(
      stripAdventureEmdashes("One way out — the sluice. One guard — asleep."),
    ).toBe("One way out: the sluice. One guard: asleep.");
  });

  it("keeps a colon after a label", () => {
    expect(stripAdventureEmdashes("**Mill** — a ruin — haunted")).toBe(
      "**Mill**: a ruin: haunted",
    );
    expect(
      stripAdventureEmdashes("Mill — the wheel — now still — creaks."),
    ).toBe("Mill: the wheel, now still, creaks.");
  });

  it("does not leave a stray comma when a dash has nothing beside it", () => {
    expect(stripAdventureEmdashes("Wait — no — ")).toBe("Wait: no:");
    expect(stripAdventureEmdashes("No dashes here.")).toBe("No dashes here.");
  });
});
