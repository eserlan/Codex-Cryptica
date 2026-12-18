import { describe, expect, it } from "vitest";
import {
  appendGmOnlySecrets,
  extractTableCardSecrets,
  routeTableCardSecretHandoff,
  routeTableCardSecrets,
} from "./generator-table-card-secrets";

const secret =
  "- **Knowledge & Secrets**: Hidden heir.\n  Wrapped detail.\n  - Nested clue.";

describe("Table Card secret routing", () => {
  it("moves entire secret blocks once while retaining public peer bullets", () => {
    const content = `### The Six Elements\n- **Name**: Vale\n${secret}\n- **Role**: Guide`;
    const routed = routeTableCardSecretHandoff(content, secret, true);
    expect(routed.content).toContain("- **Role**: Guide");
    expect(routed.content).toContain(
      "*The sixth element (secrets) is in GM Reference for spoiler protection.*",
    );
    expect(routed.content).not.toContain("Hidden heir");
    expect(routed.lore).toBe(`### GM-Only Secrets\n${secret}`);
  });

  it("leaves ordinary generators and fenced examples untouched", () => {
    expect(routeTableCardSecrets(secret, "Lore", false)).toEqual({
      content: secret,
      lore: "Lore",
      gmOnlyBullets: [],
    });
    const fenced = `~~~md\n${secret}\n~~~`;
    const secrets: string[] = [];
    expect(extractTableCardSecrets(fenced, secrets)).toBe(fenced);
    expect(secrets).toEqual([]);
  });

  it("does not append secrets already present in GM lore", () => {
    expect(appendGmOnlySecrets(secret, [secret])).toBe(secret);
    expect(appendGmOnlySecrets("Notes", [])).toBe("Notes");
    expect(appendGmOnlySecrets("Notes", [secret])).toBe(
      `Notes\n\n### GM-Only Secrets\n${secret}`,
    );
  });

  it("explains the five remaining cues without repeating the note", () => {
    const content = `### The Six Elements\n${["Name", "Role", "Look", "Voice", "Want"].map((label) => `- **${label}**: Cue`).join("\n")}\n${secret}`;
    const routed = routeTableCardSecretHandoff(content, "", true);
    expect(routed.content).toContain(
      "*Five public cues below; the sixth element (secrets) is in GM Reference for spoiler protection.*",
    );
    expect(
      routeTableCardSecretHandoff(routed.content, routed.lore, true).content,
    ).toBe(routed.content);
  });
});
