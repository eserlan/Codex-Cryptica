import { beforeEach, describe, expect, it, vi } from "vitest";
import type {
  AdventureSession,
  EsserLedgerEntry,
} from "@codex/adventure-engine";

const updateEntity = vi.hoisted(() => vi.fn());
const sheet = vi.hoisted(() => ({
  templateId: "builtin-esser-character",
  fields: [
    { id: "strikes", label: "Strikes", type: "counter", value: 0, max: 3 },
  ],
}));

vi.mock("#lib/stores/vault.svelte.js", () => ({
  vault: {
    updateEntity,
    entities: { "pc-1": { id: "pc-1", statSheet: sheet } },
  },
}));
vi.mock("#lib/stores/system-profile.svelte.js", () => ({
  systemProfileStore: { activeProfile: { id: "esser" } },
}));

import { defaultAdventureEsserPort } from "./adventure-esser-port.default";

const session = {
  playerCharacter: { kind: "canonical", recordId: "pc-1", name: "Mara" },
} as unknown as AdventureSession;
const entry = { action: "strike" } as unknown as EsserLedgerEntry;

describe("default ESSER port sheet writes", () => {
  beforeEach(() => updateEntity.mockReset());

  it("treats a rejected vault update (false) as a failure, not success", async () => {
    updateEntity.mockResolvedValue(false);
    await expect(
      defaultAdventureEsserPort.applyLedgerEntry(session, entry),
    ).rejects.toThrow();
  });

  it("succeeds when the vault saves the sheet", async () => {
    updateEntity.mockResolvedValue(true);
    const result = await defaultAdventureEsserPort.applyLedgerEntry(
      session,
      entry,
    );
    expect(result).toMatchObject({ ok: true });
  });
});
