import { describe, it, expect } from "vitest";
import { buildSystemInstruction } from "./system-instructions";

describe("buildSystemInstruction", () => {
  it("should build standard instructions when demoMode is false", () => {
    const result = buildSystemInstruction(false);
    expect(result).toContain("Lore Oracle");
    expect(result).not.toContain("DEMO_MODE_ACTIVE");
    expect(result).toContain("archivist of worlds");
    expect(result).toContain("The vault is the canonical source of truth");
    expect(result).toContain("Canonical Priority");
    expect(result).toContain("Naming & Anti-Cliché Rules");
    expect(result).toContain("Vane");
    expect(result).toContain("Kaelen");
    expect(result).toContain("Do NOT append artificial labels");
    expect(result).toContain("I cannot find that in your records.");
  });

  it("should build demo instructions when demoMode is true", () => {
    const result = buildSystemInstruction(true);
    expect(result).toContain("Lore Oracle");
    expect(result).toContain("DEMO_MODE_ACTIVE");
    expect(result).toContain("transient");
    expect(result).toContain("Save as Campaign");
  });

  it("includes Adventure Play canon precedence when not in guest mode, and omits it in guest mode", () => {
    const standard = buildSystemInstruction(false, undefined, false);
    expect(standard).toContain("Adventure Play Context (Provisional)");
    expect(standard).toContain("Canonical Vault records always outrank");

    const guest = buildSystemInstruction(false, undefined, true);
    expect(guest).not.toContain("Adventure Play Context (Provisional)");
  });
});
