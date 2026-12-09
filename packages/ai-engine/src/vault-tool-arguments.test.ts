import { describe, expect, it } from "vitest";
import { parseIdOnlyArgs, parseSearchVaultArgs } from "./vault-tool-arguments";

describe("vault tool arguments", () => {
  it("trims query and ID arguments and preserves an omitted limit", () => {
    expect(parseSearchVaultArgs({ query: "  Pagen  " })).toEqual({
      ok: true,
      data: { query: "Pagen" },
    });
    expect(parseSearchVaultArgs({ query: "king", limit: 10 })).toEqual({
      ok: true,
      data: { query: "king", limit: 10 },
    });
    expect(parseIdOnlyArgs({ id: "  king-tamas  " })).toEqual({
      ok: true,
      data: { id: "king-tamas" },
    });
  });

  it.each([0, 11, 1.5, "5", null, NaN])(
    "rejects the invalid search limit %s",
    (limit) => {
      expect(parseSearchVaultArgs({ query: "king", limit })).toEqual({
        ok: false,
        error: "limit must be an integer between 1 and 10",
      });
    },
  );

  it("rejects empty required values and unexpected keys before other validation", () => {
    expect(parseSearchVaultArgs({ query: " " })).toEqual({
      ok: false,
      error: "query must be a non-empty string",
    });
    expect(parseIdOnlyArgs({ id: 3 })).toEqual({
      ok: false,
      error: "id must be a non-empty string",
    });
    expect(parseSearchVaultArgs({ extra: true })).toEqual({
      ok: false,
      error: "Unrecognized key: extra",
    });
    expect(parseIdOnlyArgs({ id: "king", extra: true })).toEqual({
      ok: false,
      error: "Unrecognized key: extra",
    });
  });
});
