import { threadTopicWords } from "./dialogue-pacing";
import {
  MAX_THREAD_TOKENS,
  MAX_THREAD_FACTS,
  pushBoundedUnique,
} from "./emergent-thread-collections";
import { findBestMatchingThread } from "./emergent-thread-matching";
import type {
  AdventureOocExchange,
  AdventureSession,
  EmergentThread,
} from "./types";

/** Attaches OOC-established facts to a matching open emergent thread. */
export function syncEmergentThreadsFromOoc(
  session: AdventureSession,
  exchange: AdventureOocExchange,
  committedFactIds: readonly string[],
): EmergentThread[] | undefined {
  const existing = session.emergentThreads;
  if (!existing?.length || committedFactIds.length === 0) return existing;
  const tokens = [
    ...threadTopicWords(`${exchange.question} ${exchange.answer ?? ""}`),
  ];
  const matched = findBestMatchingThread(
    existing,
    tokens,
    [],
    committedFactIds,
  );
  if (!matched) return existing;
  const updated: EmergentThread = {
    ...matched,
    provenance: matched.provenance === "play" ? "mixed" : matched.provenance,
    topicTokens: pushBoundedUnique(
      matched.topicTokens,
      tokens,
      MAX_THREAD_TOKENS,
    ),
    linkedFactIds: pushBoundedUnique(
      matched.linkedFactIds,
      committedFactIds,
      MAX_THREAD_FACTS,
    ),
  };
  return existing.map((t) => (t.id === matched.id ? updated : t));
}
