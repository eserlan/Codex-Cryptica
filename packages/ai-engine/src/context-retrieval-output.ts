import {
  entityContentHash,
  type LoreEntry,
  type OracleRetrievedCandidateDiagnostic,
} from "@codex/oracle-engine";
import type { VaultMinimal } from "schema";
import type { RetrievalContextAssembly } from "./context-retrieval-assembly";
import type { retrieveContextCandidates } from "./context-retrieval-candidates";
import { availableRecordTitles } from "./context-retrieval-records";

export interface RetrievalContextResult {
  content: string;
  primaryEntityId?: string;
  sourceIds: string[];
  entries: LoreEntry[];
  activeStyleTitle?: string;
  noRelevantMatch?: boolean;
  diagnostics?: { candidates: OracleRetrievedCandidateDiagnostic[] };
}

export function buildRetrievalResult({
  assembly,
  candidates,
  vault,
  excludeTitles,
  internalExclusions,
  styleContext,
  activeStyleTitle,
}: {
  assembly: RetrievalContextAssembly;
  candidates: Awaited<ReturnType<typeof retrieveContextCandidates>>;
  vault: VaultMinimal;
  excludeTitles: Set<string>;
  internalExclusions: Set<string>;
  styleContext: string;
  activeStyleTitle?: string;
}): RetrievalContextResult {
  let content = assembly.content(candidates.pinned);
  if (assembly.isEmpty && excludeTitles.size === 0) {
    const titles = availableRecordTitles(vault, internalExclusions);
    if (titles)
      content = `--- Available Records ---\nYou have records on the following subjects: ${titles}. None specifically matched, but they are available.`;
  }
  if (candidates.noRelevantMatch) {
    // This per-turn status must stay out of send-once lore entries, which
    // would otherwise weaken later grounded turns after the note is stale.
    content =
      "--- Retrieval Status ---\nNo relevant Vault evidence was found for this turn. Listed record names are navigation hints, not supporting facts.\n\n" +
      content;
  }
  // Style follows the send-once / resend-on-change rule under a synthetic id.
  if (styleContext)
    assembly.entries.unshift({
      id: "__style__",
      snippet: styleContext,
      hash: entityContentHash(styleContext),
    });
  return {
    content: styleContext + content,
    primaryEntityId: candidates.primaryEntityId || undefined,
    sourceIds: assembly.sourceIds,
    entries: assembly.entries,
    activeStyleTitle,
    noRelevantMatch: candidates.noRelevantMatch,
    ...(vault.isGuest
      ? {}
      : { diagnostics: { candidates: candidates.diagnostics.candidates } }),
  };
}
