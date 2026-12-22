import {
  optionalGroundingRecordIds,
  requiredGroundingSources,
  selectGroundingCandidates,
  type AdventureSession,
  type ResolvedSourceExcerpt,
} from "@codex/adventure-engine";
import type { AdventureSourceResolver } from "./adventure-context-records";
import {
  createPeriodPolicy,
  sourceExcerpt,
} from "./adventure-source-projection";

/** Recheck explicitly selected records after asynchronous retrieval. */
export async function verifyRequiredSources(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
): Promise<void> {
  const optional = optionalGroundingRecordIds(session);
  for (const reference of requiredGroundingSources(session)) {
    if (optional.has(reference.recordId)) continue;
    if (!(await resolver.getById(session.vaultId, reference.recordId))) {
      throw new Error("required-source-unavailable");
    }
  }
}

export async function resolveAnchors(
  resolver: AdventureSourceResolver,
  session: AdventureSession,
): Promise<ResolvedSourceExcerpt[]> {
  const policy = await createPeriodPolicy(resolver, session);
  const excerpts: ResolvedSourceExcerpt[] = [];
  const references = requiredGroundingSources(session);
  const optional = optionalGroundingRecordIds(session);
  selectGroundingCandidates(
    references.map((reference) => reference.recordId),
    [],
  );
  for (const reference of references) {
    const record = await resolver.getById(session.vaultId, reference.recordId);
    if (!record) {
      if (optional.has(reference.recordId)) continue;
      throw new Error("required-source-unavailable");
    }
    const { content, lore } = sourceExcerpt(
      record,
      policy,
      Math.max(8_000, record.text.length, record.lore?.length ?? 0),
    );
    excerpts.push({
      recordId: record.id,
      displayName: record.title,
      content,
      lore,
      role: reference.role,
    });
  }
  return excerpts;
}
