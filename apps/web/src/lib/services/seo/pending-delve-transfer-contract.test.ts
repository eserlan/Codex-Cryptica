import { describe, expect, it } from "vitest";
import {
  PENDING_DELVE_CANVAS_KEY,
  PendingDelveTransferSchema,
  createPendingDelveTransfer,
} from "./pending-delve-transfer-contract";

describe("pending-delve-transfer-contract", () => {
  it("builds a validated version-1 transfer with default dungeon kind", () => {
    const transfer = createPendingDelveTransfer(
      { name: "Sunken Vault", nodes: [] },
      {
        type: "location",
        title: "Sunken Vault",
        content: "A flooded crypt beneath the harbor.",
        labels: ["imported-draft"],
        status: "active",
      },
    );

    expect(PENDING_DELVE_CANVAS_KEY).toBe("__codex_pending_canvas");
    expect(transfer).toEqual({
      version: 1,
      canvas: { name: "Sunken Vault", nodes: [] },
      sourceEntity: {
        title: "Sunken Vault",
        content: "A flooded crypt beneath the harbor.",
        type: "location",
        kind: "dungeon",
        labels: ["imported-draft"],
        status: "active",
      },
    });
    expect(PendingDelveTransferSchema.safeParse(transfer).success).toBe(true);
  });

  it("rejects an invalid non-object canvas payload", () => {
    expect(() =>
      createPendingDelveTransfer("not-a-canvas", {
        type: "location",
        title: "Broken Delve",
        content: "Invalid payload",
        labels: ["imported-draft"],
        status: "active",
      }),
    ).toThrow();
  });
});
