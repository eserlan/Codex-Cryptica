import type { AdventureSession, AdventureTurnProposal } from "./types";
import { normalize } from "./hidden-leakage-fields";

function addKnownSecretIds(
  ids: readonly string[] | undefined,
  knownSecretIds: Set<string>,
  revealed: Set<string>,
): void {
  for (const id of ids ?? []) {
    if (knownSecretIds.has(id)) revealed.add(id);
  }
}

function collectRevealedFromSession(
  session: AdventureSession | undefined,
  knownSecretIds: Set<string>,
  revealed: Set<string>,
): void {
  if (!session) return;
  for (const secret of session.hiddenState.secrets) {
    knownSecretIds.add(secret.id);
    if (secret.status === "revealed") revealed.add(secret.id);
  }
  addKnownSecretIds(
    session.packageProgress?.revealedSecretIds,
    knownSecretIds,
    revealed,
  );
  for (const turn of session.turns) {
    addKnownSecretIds(turn.revealedSecretIds, knownSecretIds, revealed);
  }
}

export function secretIdAuthorization(
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
  packageSecretTexts?: Readonly<Record<string, string>>,
): { knownSecretIds: Set<string>; revealed: Set<string> } {
  const revealed = new Set<string>();
  const knownSecretIds = new Set<string>(Object.keys(packageSecretTexts ?? {}));
  collectRevealedFromSession(session, knownSecretIds, revealed);
  if (proposal?.kind === "complete") {
    addKnownSecretIds(proposal.revealSecretIds, knownSecretIds, revealed);
  }
  return { knownSecretIds, revealed };
}

export function authorisedRevealedSecretIds(
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
  packageSecretTexts?: Readonly<Record<string, string>>,
): Set<string> {
  return secretIdAuthorization(session, proposal, packageSecretTexts).revealed;
}

export function collectRevealedSecretTexts(
  revealedIds: Set<string>,
  session?: AdventureSession,
  packageSecretTexts?: Record<string, string>,
): Set<string> {
  const revealedTexts = new Set<string>();
  for (const secret of session?.hiddenState.secrets ?? []) {
    if (revealedIds.has(secret.id)) revealedTexts.add(normalize(secret.text));
  }
  for (const [id, text] of Object.entries(packageSecretTexts ?? {})) {
    if (revealedIds.has(id)) revealedTexts.add(normalize(text));
  }
  return revealedTexts;
}
