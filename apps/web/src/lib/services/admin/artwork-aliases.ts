import { NON_CUE_META_LABELS } from "@codex/adventure-artwork-engine/cues";
import { AdminArtworkAliasUpsertSchema, normalizeAdminActor } from "schema";
import { AdminConsoleService, type Audited } from "./admin-console";

export function validateCueAliasDraft(
  aliasInput: string,
  canonicalInput: string,
):
  | { ok: true; alias: string; canonicalCue: string }
  | { ok: false; error: string } {
  const alias = aliasInput.trim().toLowerCase();
  const canonicalCue = canonicalInput.trim().toLowerCase();
  const parsed = AdminArtworkAliasUpsertSchema.safeParse({
    alias,
    canonicalCue,
  });
  if (!parsed.success) {
    return {
      ok: false,
      error:
        alias === canonicalCue && alias.length >= 2
          ? "Alias and canonical cue must differ."
          : "Alias and canonical cue must be 2–64 char kebab-case slugs (e.g. warrior -> fighter).",
    };
  }
  if (NON_CUE_META_LABELS.has(canonicalCue)) {
    return { ok: false, error: "Canonical cue cannot be a meta label." };
  }
  return { ok: true, alias, canonicalCue };
}

export interface ArtworkCueAliasRow {
  readonly alias: string;
  readonly canonicalCue: string;
  readonly updatedAt: string;
  readonly updatedBy: string | null;
}

export interface ArtworkCueAliasesResponse {
  readonly items: ArtworkCueAliasRow[];
}

export class ArtworkAliasesService extends AdminConsoleService {
  list(token: string) {
    return this.call<ArtworkCueAliasesResponse>(
      "/api/admin/artwork/aliases",
      token,
    );
  }

  upsert(
    token: string,
    alias: string,
    canonicalCue: string,
    reviewer?: string,
  ) {
    const actor = normalizeAdminActor(reviewer);
    return this.call<{ ok: true; item: ArtworkCueAliasRow } & Audited>(
      "/api/admin/artwork/aliases",
      token,
      {
        method: "PUT",
        body: {
          alias,
          canonicalCue,
          ...(actor ? { reviewer: actor } : {}),
        },
        ...(actor ? { headers: { "X-Admin-Actor": actor } } : {}),
      },
    );
  }

  remove(token: string, alias: string, reviewer?: string) {
    const actor = normalizeAdminActor(reviewer);
    return this.call<{ ok: true; alias: string } & Audited>(
      `/api/admin/artwork/aliases/${encodeURIComponent(alias)}`,
      token,
      {
        method: "DELETE",
        ...(actor ? { headers: { "X-Admin-Actor": actor } } : {}),
      },
    );
  }
}
