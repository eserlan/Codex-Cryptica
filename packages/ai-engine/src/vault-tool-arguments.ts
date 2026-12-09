import { MAX_VAULT_SEARCH_LIMIT } from "./vault-tool-contract";

type ParseResult<T> = { ok: true; data: T } | { ok: false; error: string };

function isValidSearchLimit(value: unknown): value is number {
  return (
    typeof value === "number" &&
    Number.isInteger(value) &&
    value >= 1 &&
    value <= MAX_VAULT_SEARCH_LIMIT
  );
}

export function parseSearchVaultArgs(
  raw: Record<string, unknown>,
): ParseResult<{ query: string; limit?: number }> {
  const unexpected = Object.keys(raw).find(
    (key) => key !== "query" && key !== "limit",
  );
  if (unexpected) {
    return { ok: false, error: `Unrecognized key: ${unexpected}` };
  }
  if (typeof raw.query !== "string" || raw.query.trim().length === 0) {
    return { ok: false, error: "query must be a non-empty string" };
  }
  if (raw.limit !== undefined && !isValidSearchLimit(raw.limit)) {
    return {
      ok: false,
      error: `limit must be an integer between 1 and ${MAX_VAULT_SEARCH_LIMIT}`,
    };
  }
  return {
    ok: true,
    data: {
      query: raw.query.trim(),
      ...(raw.limit !== undefined ? { limit: raw.limit } : {}),
    },
  };
}

export function parseIdOnlyArgs(
  raw: Record<string, unknown>,
): ParseResult<{ id: string }> {
  for (const key of Object.keys(raw)) {
    if (key !== "id") {
      return { ok: false, error: `Unrecognized key: ${key}` };
    }
  }
  if (typeof raw.id !== "string" || raw.id.trim().length === 0) {
    return { ok: false, error: "id must be a non-empty string" };
  }
  return { ok: true, data: { id: raw.id.trim() } };
}
