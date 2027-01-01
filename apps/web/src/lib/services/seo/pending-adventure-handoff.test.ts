import { describe, expect, it } from "vitest";
import {
  clearPendingAdventureChoices,
  createPendingAdventureEnvelope,
  MAX_PENDING_ADVENTURE_BYTES,
  parsePendingAdventureEnvelope,
  PENDING_ADVENTURE_ENVELOPE_KIND,
  PendingAdventurePayloadTooLargeError,
  readPendingAdventureChoices,
  writePendingAdventureChoices,
  getPendingAdventureTitle,
} from "./pending-adventure-handoff.js";
import { MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS } from "./pending-adventure-json-scan.js";

function createMemoryStorage() {
  const map = new Map<string, string>();
  return {
    map,
    storage: {
      getItem: (key: string) => map.get(key) ?? null,
      setItem: (key: string, value: string) => {
        map.set(key, value);
      },
      removeItem: (key: string) => {
        map.delete(key);
      },
    },
  };
}

describe("pending-adventure-handoff (#6809a)", () => {
  it("creates and parses valid envelopes for one-shot, adventure-scenario, and adventure-json-v1", () => {
    for (const adventureKind of [
      "one-shot",
      "adventure-scenario",
      "adventure-json-v1",
    ] as const) {
      const envelope = createPendingAdventureEnvelope({
        packageId: `pkg-${adventureKind}`,
        sourceGeneratorType: "adventure-generator",
        adventureKind,
        data: { title: `Title ${adventureKind}`, nested: { ok: true } },
      });

      expect(envelope.kind).toBe(PENDING_ADVENTURE_ENVELOPE_KIND);
      expect(envelope.version).toBe(1);
      expect(envelope.fallbackDraft).toBeUndefined();

      const parsed = parsePendingAdventureEnvelope(JSON.stringify(envelope));
      expect(parsed).toEqual({ status: "ok", envelope });
      if (parsed.status === "ok") {
        expect(getPendingAdventureTitle(parsed.envelope)).toBe(
          `Title ${adventureKind}`,
        );
      }
    }
  });

  it("supports an optional fallbackDraft when explicitly provided", () => {
    const envelope = createPendingAdventureEnvelope({
      packageId: "pkg-fallback",
      sourceGeneratorType: "one-shot-adventure-generator",
      adventureKind: "one-shot",
      data: { title: "Grey Quay" },
      fallbackDraft: {
        type: "note",
        title: "Grey Quay",
        content: "Markdown fallback",
        labels: ["one-shot"],
        status: "active",
      },
    });

    const parsed = parsePendingAdventureEnvelope(JSON.stringify(envelope));
    expect(parsed.status).toBe("ok");
    if (parsed.status === "ok") {
      expect(parsed.envelope.fallbackDraft?.title).toBe("Grey Quay");
      expect(parsed.envelope.fallbackDraft?.content).toBe("Markdown fallback");
    }
  });

  it("rejects payloads exceeding MAX_PENDING_ADVENTURE_BYTES on creation and parsing", () => {
    const oversizedText = "x".repeat(MAX_PENDING_ADVENTURE_BYTES + 100);
    expect(() =>
      createPendingAdventureEnvelope({
        packageId: "pkg-big",
        sourceGeneratorType: "adventure-generator",
        adventureKind: "one-shot",
        data: { title: "Too Big", blob: oversizedText },
      }),
    ).toThrow(PendingAdventurePayloadTooLargeError);

    const rawTooBig = JSON.stringify({
      kind: PENDING_ADVENTURE_ENVELOPE_KIND,
      version: 1,
      packageId: "pkg-big",
      sourceGeneratorType: "adventure-generator",
      adventureKind: "one-shot",
      data: { title: "Too Big", blob: oversizedText },
    });
    expect(parsePendingAdventureEnvelope(rawTooBig)).toMatchObject({
      status: "invalid",
      message: expect.stringContaining("1 MiB"),
      packageId: "pkg-big",
    });

    // Multi-byte UTF-8 under 1 MiB character length but over 1 MiB bytes
    const multiByte = "🐉".repeat(300_000);
    const rawMultiByte = JSON.stringify({
      kind: PENDING_ADVENTURE_ENVELOPE_KIND,
      version: 1,
      packageId: "pkg-utf8",
      sourceGeneratorType: "adventure-generator",
      adventureKind: "one-shot",
      data: { title: "Multi-byte", blob: multiByte },
    });
    expect(rawMultiByte.length).toBeLessThan(MAX_PENDING_ADVENTURE_BYTES);
    expect(parsePendingAdventureEnvelope(rawMultiByte)).toMatchObject({
      status: "invalid",
      message: expect.stringContaining("1 MiB"),
      packageId: "pkg-utf8",
    });
  });

  it("passes through legacy large dataUrl drafts and non-adventure JSON as not_adventure", () => {
    const hugeLegacy = JSON.stringify({
      type: "location",
      title: "Big Star System",
      content: "Orbital map",
      packageId: "pkg-legacy-ignored",
      mapImageDataUrl:
        "data:image/png;base64," +
        "A".repeat(MAX_PENDING_ADVENTURE_BYTES + 5000),
    });
    expect(parsePendingAdventureEnvelope(hugeLegacy)).toEqual({
      status: "not_adventure",
    });

    const hugeLegacyWithSubstring = JSON.stringify({
      type: "note",
      title: "Legacy Draft Mentioning Envelope",
      content:
        'Mentions "kind": "codex-pending-adventure" in prose ' +
        "A".repeat(MAX_PENDING_ADVENTURE_BYTES + 5000),
      nested: { kind: PENDING_ADVENTURE_ENVELOPE_KIND },
    });
    expect(parsePendingAdventureEnvelope(hugeLegacyWithSubstring)).toEqual({
      status: "not_adventure",
    });

    const hugeLegacyArray = JSON.stringify([
      {
        kind: PENDING_ADVENTURE_ENVELOPE_KIND,
        type: "note",
        title: "Array Draft",
        content: "B".repeat(MAX_PENDING_ADVENTURE_BYTES + 5000),
      },
    ]);
    expect(parsePendingAdventureEnvelope(hugeLegacyArray)).toEqual({
      status: "not_adventure",
    });

    const hugeEnvelopeKindLast = JSON.stringify({
      version: 1,
      packageId: "pkg-late-kind",
      sourceGeneratorType: "adventure-generator",
      adventureKind: "one-shot",
      data: {
        title: "Late Kind",
        blob: "x".repeat(MAX_PENDING_ADVENTURE_BYTES),
      },
      kind: PENDING_ADVENTURE_ENVELOPE_KIND,
    });
    expect(parsePendingAdventureEnvelope(hugeEnvelopeKindLast)).toMatchObject({
      status: "invalid",
      message: expect.stringContaining("1 MiB"),
      packageId: "pkg-late-kind",
    });

    const hugeEnvelopePackageLast = JSON.stringify({
      kind: PENDING_ADVENTURE_ENVELOPE_KIND,
      version: 1,
      data: { blob: "x".repeat(MAX_PENDING_ADVENTURE_BYTES) },
      packageId: "  pkg-late-id  ",
    });
    expect(
      parsePendingAdventureEnvelope(hugeEnvelopePackageLast),
    ).toMatchObject({
      status: "invalid",
      packageId: "pkg-late-id",
    });

    expect(
      parsePendingAdventureEnvelope(
        JSON.stringify({ type: "character", title: "Kael", content: "Rogue" }),
      ),
    ).toEqual({ status: "not_adventure" });
    expect(
      parsePendingAdventureEnvelope(
        JSON.stringify([{ type: "note", title: "A", content: "B" }]),
      ),
    ).toEqual({ status: "not_adventure" });
    expect(parsePendingAdventureEnvelope("not-valid-json{")).toEqual({
      status: "not_adventure",
    });
    expect(parsePendingAdventureEnvelope("")).toEqual({
      status: "not_adventure",
    });
  });

  it("rejects unsafe prototype keys on both creation and parsing without throwing", () => {
    for (const unsafeKey of ["__proto__", "constructor", "prototype"]) {
      const poison = JSON.parse(`{"${unsafeKey}":{"polluted":true}}`) as Record<
        string,
        unknown
      >;
      expect(() =>
        createPendingAdventureEnvelope({
          packageId: "pkg-poison",
          sourceGeneratorType: "adventure-generator",
          adventureKind: "one-shot",
          data: poison,
        }),
      ).toThrow(/Disallowed key/);

      const rawPoison = `{"kind":"${PENDING_ADVENTURE_ENVELOPE_KIND}","version":1,"packageId":"pkg-poison","sourceGeneratorType":"adventure-generator","adventureKind":"one-shot","data":{"${unsafeKey}":{"polluted":true}}}`;
      expect(parsePendingAdventureEnvelope(rawPoison)).toMatchObject({
        status: "invalid",
        message: expect.stringContaining(unsafeKey),
        packageId: "pkg-poison",
      });
    }
  });

  it("rejects schema mismatches and excessive nesting cleanly while recovering bounded packageId", () => {
    expect(
      parsePendingAdventureEnvelope(
        JSON.stringify({
          kind: PENDING_ADVENTURE_ENVELOPE_KIND,
          version: 2,
          packageId: " pkg-v2 ",
          sourceGeneratorType: "adventure-generator",
          adventureKind: "one-shot",
          data: {},
        }),
      ),
    ).toMatchObject({ status: "invalid", packageId: "pkg-v2" });

    expect(
      parsePendingAdventureEnvelope(
        `{"kind":"${PENDING_ADVENTURE_ENVELOPE_KIND}","version":1,"packageId":"pkg-corrupt","data":{broken`,
      ),
    ).toMatchObject({ status: "invalid", packageId: "pkg-corrupt" });

    const overlong = parsePendingAdventureEnvelope(
      JSON.stringify({
        kind: PENDING_ADVENTURE_ENVELOPE_KIND,
        version: 2,
        packageId: "a".repeat(129),
        sourceGeneratorType: "adventure-generator",
        adventureKind: "one-shot",
        data: {},
      }),
    );
    expect(overlong.status).toBe("invalid");
    if (overlong.status === "invalid") {
      expect(overlong.packageId).toBeUndefined();
    }

    const blankId = parsePendingAdventureEnvelope(
      JSON.stringify({
        kind: PENDING_ADVENTURE_ENVELOPE_KIND,
        version: 1,
        packageId: "   ",
        sourceGeneratorType: "adventure-generator",
        adventureKind: "one-shot",
        data: {},
      }),
    );
    expect(blankId.status).toBe("invalid");
    if (blankId.status === "invalid") {
      expect(blankId.packageId).toBeUndefined();
    }

    let deep: Record<string, unknown> = { title: "Leaf" };
    for (let i = 0; i < 70; i += 1) {
      deep = { child: deep };
    }
    expect(
      parsePendingAdventureEnvelope(
        JSON.stringify({
          kind: PENDING_ADVENTURE_ENVELOPE_KIND,
          version: 1,
          packageId: "pkg-deep",
          sourceGeneratorType: "adventure-generator",
          adventureKind: "one-shot",
          data: deep,
        }),
      ),
    ).toMatchObject({
      status: "invalid",
      message: expect.stringContaining("depth"),
      packageId: "pkg-deep",
    });
  });

  it("extracts titles for nested adventure-scenario formats and falls back cleanly", () => {
    expect(
      getPendingAdventureTitle({
        kind: PENDING_ADVENTURE_ENVELOPE_KIND,
        version: 1,
        packageId: "p1",
        sourceGeneratorType: "adventure-generator",
        adventureKind: "adventure-scenario",
        data: { scenario: { title: "Nested Scenario" } },
      }),
    ).toBe("Nested Scenario");

    expect(
      getPendingAdventureTitle({
        kind: PENDING_ADVENTURE_ENVELOPE_KIND,
        version: 1,
        packageId: "p2",
        sourceGeneratorType: "adventure-generator",
        adventureKind: "adventure-scenario",
        data: { canvas: { name: "Canvas Adventure" } },
      }),
    ).toBe("Canvas Adventure");

    expect(
      getPendingAdventureTitle({
        kind: PENDING_ADVENTURE_ENVELOPE_KIND,
        version: 1,
        packageId: "p3",
        sourceGeneratorType: "adventure-generator",
        adventureKind: "adventure-json-v1",
        data: {},
      }),
    ).toBe("Generated Adventure");
  });

  it("reads, writes, validates, and clears per-package modal choices safely", () => {
    const { map, storage } = createMemoryStorage();
    const pkgId = "pkg-choices-1";

    expect(readPendingAdventureChoices(pkgId, storage)).toBeNull();

    const wrote = writePendingAdventureChoices(
      pkgId,
      {
        noteTitle: "Custom Title",
        gmOnly: false,
        parentId: "parent-1",
        confirmedReuse: { "npc-1": "ent-1" },
        targetVaultId: "vault-2",
      },
      storage,
    );
    const choicesKey = `__codex_pending_adventure_choices:${pkgId}`;
    expect(wrote).toBe(true);
    expect(map.has(choicesKey)).toBe(true);
    expect(readPendingAdventureChoices(pkgId, storage)).toEqual({
      noteTitle: "Custom Title",
      gmOnly: false,
      parentId: "parent-1",
      confirmedReuse: { "npc-1": "ent-1" },
      targetVaultId: "vault-2",
    });

    // Corrupt JSON returns null
    map.set(choicesKey, "{broken");
    expect(readPendingAdventureChoices(pkgId, storage)).toBeNull();

    // Unsafe key in choices returns null / refuses write
    map.set(choicesKey, '{"confirmedReuse":{"__proto__":"bad"}}');
    expect(readPendingAdventureChoices(pkgId, storage)).toBeNull();

    const poisonedChoices = JSON.parse('{"confirmedReuse":{"__proto__":"x"}}');
    expect(writePendingAdventureChoices(pkgId, poisonedChoices, storage)).toBe(
      false,
    );

    clearPendingAdventureChoices(pkgId, storage);
    expect(map.has(choicesKey)).toBe(false);

    // Storage failures never throw from best-effort choices helpers
    const failingStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("quota");
      },
      removeItem: () => {
        throw new Error("blocked");
      },
    };
    expect(readPendingAdventureChoices(pkgId, failingStorage)).toBeNull();
    expect(
      writePendingAdventureChoices(pkgId, { gmOnly: true }, failingStorage),
    ).toBe(false);
    expect(() =>
      clearPendingAdventureChoices(pkgId, failingStorage),
    ).not.toThrow();
  });

  it("enforces MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS consistently across creation, parsing, and choices helpers", () => {
    const { map, storage } = createMemoryStorage();
    const maxId = "a".repeat(MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS);
    const overlongId = "a".repeat(MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS + 1);

    // 128-char trimmed packageId succeeds everywhere
    const validEnvelope = createPendingAdventureEnvelope({
      packageId: `  ${maxId}  `,
      sourceGeneratorType: "adventure-generator",
      adventureKind: "one-shot",
      data: { title: "Boundary OK" },
    });
    expect(validEnvelope.packageId).toBe(maxId);
    expect(
      parsePendingAdventureEnvelope(JSON.stringify(validEnvelope)),
    ).toEqual({ status: "ok", envelope: validEnvelope });
    expect(
      writePendingAdventureChoices(
        `  ${maxId}  `,
        { noteTitle: "Limit OK" },
        storage,
      ),
    ).toBe(true);
    expect(map.has(`__codex_pending_adventure_choices:${maxId}`)).toBe(true);
    expect(readPendingAdventureChoices(maxId, storage)).toEqual({
      noteTitle: "Limit OK",
    });
    clearPendingAdventureChoices(`  ${maxId}  `, storage);
    expect(map.size).toBe(0);

    // 129-char and blank packageIds are rejected everywhere with no keys written/read/cleared
    for (const invalidId of [overlongId, "   ", ""]) {
      expect(() =>
        createPendingAdventureEnvelope({
          packageId: invalidId,
          sourceGeneratorType: "adventure-generator",
          adventureKind: "one-shot",
          data: { title: "Invalid ID" },
        }),
      ).toThrow();

      const parsed = parsePendingAdventureEnvelope(
        JSON.stringify({
          kind: PENDING_ADVENTURE_ENVELOPE_KIND,
          version: 1,
          packageId: invalidId,
          sourceGeneratorType: "adventure-generator",
          adventureKind: "one-shot",
          data: { title: "Invalid ID" },
        }),
      );
      expect(parsed.status).toBe("invalid");
      if (parsed.status === "invalid") {
        expect(parsed.packageId).toBeUndefined();
      }

      expect(
        writePendingAdventureChoices(
          invalidId,
          { noteTitle: "Should not write" },
          storage,
        ),
      ).toBe(false);
      expect(map.size).toBe(0);
    }

    // Even if a >128-char key existed in storage, read/clear refuse to touch it
    const poisonedKey = `__codex_pending_adventure_choices:${overlongId}`;
    map.set(poisonedKey, JSON.stringify({ noteTitle: "Orphan" }));
    expect(readPendingAdventureChoices(overlongId, storage)).toBeNull();
    clearPendingAdventureChoices(overlongId, storage);
    expect(map.has(poisonedKey)).toBe(true);
  });
});
