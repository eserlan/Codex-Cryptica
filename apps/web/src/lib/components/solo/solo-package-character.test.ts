import { describe, expect, it } from "vitest";
import {
  AdventureJsonV1Schema,
  type AdventureJsonV1,
} from "@codex/adventure-engine";
import minimalRaw from "../../../../static/schemas/adventure-json/examples/minimal.v1.json";
import {
  createDefaultPackageCharacterChoice,
  isPackageCharacterChoiceValid,
  matchPackageCharacterPresets,
  resolveDefaultPackageCharacter,
  resolvePackagePlayerCharacter,
} from "./solo-package-character.js";

function pkgWith(overrides: {
  title?: string;
  theme?: string[];
  tone?: string;
  systemName?: string;
}): AdventureJsonV1 {
  const base = AdventureJsonV1Schema.parse(minimalRaw);
  return {
    ...base,
    title: overrides.title ?? base.title,
    premise: {
      ...base.premise,
      ...(overrides.theme ? { theme: overrides.theme } : {}),
      ...(overrides.tone ? { tone: overrides.tone } : {}),
    },
    ...(overrides.systemName
      ? { system: { ...base.system, name: overrides.systemName } }
      : {}),
  };
}

describe("solo-package-character", () => {
  it("matches genre archetypes for Sci-Fi, Cyberpunk, Horror, Western, Fantasy, and Mystery", () => {
    expect(
      matchPackageCharacterPresets(
        pkgWith({ theme: ["sci-fi"], tone: "cosmic survival" }),
      )[0]?.id,
    ).toBe("sera-vance");
    expect(
      matchPackageCharacterPresets(
        pkgWith({ theme: ["cyberpunk"], tone: "neon noir" }),
      )[0]?.id,
    ).toBe("rin-sato");
    expect(
      matchPackageCharacterPresets(pkgWith({ theme: ["gothic", "horror"] }))[0]
        ?.id,
    ).toBe("toren-ash");
    expect(
      matchPackageCharacterPresets(
        pkgWith({ theme: ["western"], title: "Blood at Red Canyon" }),
      )[0]?.id,
    ).toBe("caleb-rye");
    expect(
      matchPackageCharacterPresets(
        pkgWith({ theme: ["classic-fantasy"], title: "Harbor Watch" }),
      )[0]?.id,
    ).toBe("mara-vale");
    expect(
      matchPackageCharacterPresets(
        pkgWith({ theme: ["mystery", "investigation"] }),
      )[0]?.id,
    ).toBe("kaelen-ward");
  });

  it("uses a neutral fallback without Mara Vale bleed when package genre is unlabelled", () => {
    const unlabelled = AdventureJsonV1Schema.parse(minimalRaw);
    const ranked = matchPackageCharacterPresets(unlabelled);
    expect(ranked[0]?.id).toBe("rowan-hale");
    const defaultCharacter = resolveDefaultPackageCharacter(unlabelled);
    expect(defaultCharacter.kind).toBe("provisional");
    expect(defaultCharacter.name).not.toBe("Mara Vale");
    expect(createDefaultPackageCharacterChoice(unlabelled)).toEqual({
      kind: "preset",
      presetId: "rowan-hale",
    });
  });

  it("rejects empty or whitespace custom character names and resolves valid custom characters", () => {
    const pkg = pkgWith({ theme: ["cyberpunk"] });
    expect(
      isPackageCharacterChoiceValid({
        kind: "custom",
        name: "   ",
        description: "Courier",
      }),
    ).toBe(false);
    expect(
      resolvePackagePlayerCharacter(
        { kind: "custom", name: "   ", description: "Courier" },
        pkg,
      ),
    ).toEqual({
      ok: false,
      message: "Enter a character name before starting.",
    });

    const valid = resolvePackagePlayerCharacter(
      {
        kind: "custom",
        name: "  Vesper  ",
        description: "Ex-orbital courier with a cracked visor.",
      },
      pkg,
    );
    expect(valid).toEqual({
      ok: true,
      playerCharacter: {
        kind: "provisional",
        name: "Vesper",
        description: "Ex-orbital courier with a cracked visor.",
      },
    });
  });

  it("resolves canonical Vault characters with player-character sourceRecords", () => {
    const pkg = pkgWith({ theme: ["fantasy"] });
    const resolved = resolvePackagePlayerCharacter(
      { kind: "vault", recordId: "char-lira", name: "Lira" },
      pkg,
    );
    expect(resolved).toEqual({
      ok: true,
      playerCharacter: {
        kind: "canonical",
        name: "Lira",
        recordId: "char-lira",
      },
      sourceRecords: [
        {
          recordId: "char-lira",
          recordType: "character",
          displayName: "Lira",
          role: "player-character",
          availability: "available",
        },
      ],
    });
  });
});
