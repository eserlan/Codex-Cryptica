import type { AdventureSession, AdventureTurnProposal } from "./types";

/**
 * Materialization assigns new IDs after the leakage gate. Give proposed
 * hidden additions and updates opaque diagnostic IDs so the same-turn
 * narration cannot copy a newly improvised GM-only identity.
 */
export function proposedHiddenSources(
  session: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
): Array<{ id: string; text: string; status: "hidden" | "revealed" }> {
  const commitments = (proposal.causalCommitments ?? []).map(
    (entry, index) => ({
      id: `proposed-commitment-${index}`,
      text: entry.summary,
      status: "hidden" as const,
    }),
  );
  return [
    ...commitments,
    ...proposedSecretSources(proposal.hiddenPatch?.secrets),
    ...proposedThreadSources(session, proposal.hiddenPatch?.gmThreads),
  ];
}

function proposedSecretSources(
  patch:
    | Extract<
        AdventureTurnProposal,
        { kind: "complete" }
      >["hiddenPatch"]["secrets"]
    | undefined,
): Array<{ id: string; text: string; status: "hidden" | "revealed" }> {
  if (!patch) return [];
  return [
    ...proposedAdditions(patch.add, "secret"),
    ...patch.update.map((secret) => ({
      id: secret.id,
      text: secret.text,
      status: secret.status,
    })),
  ];
}

function proposedThreadSources(
  session: AdventureSession,
  patch:
    | Extract<
        AdventureTurnProposal,
        { kind: "complete" }
      >["hiddenPatch"]["gmThreads"]
    | undefined,
): Array<{ id: string; text: string; status: "hidden" | "revealed" }> {
  if (!patch) return [];
  return [
    ...proposedAdditions(patch.add, "thread"),
    ...patch.update.map((thread) => {
      const previous = session.hiddenState.gmThreads.find(
        (candidate) => candidate.id === thread.id,
      );
      const status: "hidden" | "revealed" =
        previous?.status === "revealed" ? "revealed" : "hidden";
      return {
        id: thread.id,
        text: thread.text,
        // Revealing a legacy thread surfaces a sign, not its full GM truth.
        // Preserve prior revealed knowledge, but keep a newly surfaced thread
        // guarded for this turn.
        status,
      };
    }),
  ];
}

/**
 * Secret visibility is a persisted-state transition, not model-authored data.
 * New secrets start hidden; existing secrets keep their state unless an
 * existing ID is explicitly revealed in this turn.
 */
export function constrainHiddenSecretVisibility(
  session: AdventureSession,
  proposal: Extract<AdventureTurnProposal, { kind: "complete" }>,
): Extract<AdventureTurnProposal, { kind: "complete" }> {
  if (!proposal.hiddenPatch?.secrets) return proposal;

  const secrets = proposal.hiddenPatch.secrets;
  const revealIds = new Set(proposal.revealSecretIds);
  const storedById = new Map(
    session.hiddenState.secrets.map((secret) => [secret.id, secret]),
  );

  return {
    ...proposal,
    hiddenPatch: {
      ...proposal.hiddenPatch,
      secrets: {
        ...secrets,
        add: secrets.add.map((secret) => ({ ...secret, status: "hidden" })),
        update: secrets.update.map((secret) => ({
          ...secret,
          status:
            storedById.get(secret.id)?.status === "revealed" ||
            revealIds.has(secret.id)
              ? "revealed"
              : "hidden",
        })),
      },
    },
  };
}

function proposedAdditions(
  entries: readonly { text: string; status: "hidden" | "revealed" }[],
  kind: "secret" | "thread",
) {
  return entries.map((entry, index) => ({
    id: `proposed-${kind}-${index}`,
    text: entry.text,
    status: entry.status,
  }));
}
