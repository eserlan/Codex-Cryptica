import type {
  AdventureSession,
  AdventureTurnProposal,
  CommitMetadata,
} from "./types";
import type { PreviewLeakageContext } from "./hidden-leakage";
import {
  type HiddenLeakageFinding,
  normalize,
  playerFacingStrings,
} from "./hidden-leakage-fields";
import {
  secretIdAuthorization,
  authorisedRevealedSecretIds,
  collectRevealedSecretTexts,
} from "./package-secret-authorization";
import {
  type CompiledPackageTextGuard,
  type CompiledPackageIdGuard,
  EMPTY_TEXT_GUARD,
  EMPTY_ID_GUARD,
  compilePackageTextGuard,
  matchesPackageTextGuard,
  compilePackageIdGuard,
  matchesPackageIdGuard,
  progressGuardsFor,
} from "./package-leakage-guards";

function buildAllowedProvenanceIds(
  meta: CommitMetadata,
  progressEventIds: ReadonlySet<string>,
  knownSecretIds: ReadonlySet<string>,
): Set<string> {
  const allowed = new Set<string>();
  const addNonSecret = (ids?: readonly string[]) => {
    for (const id of ids ?? []) {
      if (id && !knownSecretIds.has(id) && !progressEventIds.has(id)) {
        allowed.add(id);
      }
    }
  };
  addNonSecret(meta.packageVisibleRecordIds);
  addNonSecret(meta.packageNonSecretRecordIds);
  addNonSecret(meta.packageSceneIds);
  addNonSecret(meta.packageActorIds);
  if (meta.packageRecordKinds) {
    for (const [id, kind] of Object.entries(meta.packageRecordKinds)) {
      if (
        id &&
        kind !== "secret" &&
        !knownSecretIds.has(id) &&
        !progressEventIds.has(id)
      ) {
        allowed.add(id);
      }
    }
  }
  return allowed;
}

const SOURCE_RECORD_IDS_ELEMENT = /\.sourceRecordIds\[\d+\]$/;

function emptyPatchList() {
  return { add: [], update: [], removeIds: [] };
}

function previewRevealProposal(
  revealSecretIds: readonly string[],
): AdventureTurnProposal {
  return {
    kind: "complete",
    narration: "",
    visiblePatch: {
      objectives: emptyPatchList(),
      activeCharacters: emptyPatchList(),
      knownFacts: emptyPatchList(),
      relationships: emptyPatchList(),
    },
    hiddenPatch: {
      secrets: emptyPatchList(),
      gmThreads: emptyPatchList(),
    },
    revealSecretIds: [...revealSecretIds],
    provisionalFacts: [],
    sourceRecordIds: [],
  };
}

/** Checks player-facing proposal text against the current pinned package. */
export function detectPackageLeakage(
  proposal: AdventureTurnProposal,
  meta: CommitMetadata,
  session?: AdventureSession,
): HiddenLeakageFinding[] {
  const { knownSecretIds, revealed: revealedIds } = secretIdAuthorization(
    session,
    proposal,
    meta.packageSecretTexts,
  );
  const progressEventIds = new Set(
    (session?.packageProgress?.events ?? []).map((event) => event.id),
  );
  const allowedProvenanceIds = buildAllowedProvenanceIds(
    meta,
    progressEventIds,
    knownSecretIds,
  );
  const packageSceneIdSet = new Set(meta.packageSceneIds ?? []);
  const fields = playerFacingStrings(proposal).filter(
    ([field, value]) =>
      !field.endsWith(".packageSceneId") &&
      !(
        field === "root.sceneTransition.sceneId" && packageSceneIdSet.has(value)
      ) &&
      !(
        (field.endsWith(".sourceRecordId") ||
          SOURCE_RECORD_IDS_ELEMENT.test(field)) &&
        (revealedIds.has(value) || allowedProvenanceIds.has(value))
      ),
  );
  return detectPackageFieldsLeakage(fields, meta, session, proposal);
}

/** Checks partial player-facing text (such as a streamed preview) against pinned package guards. */
export function detectPackageTextLeakage(
  text: string,
  meta: Pick<
    CommitMetadata,
    "packageGmOnlyText" | "packageRecordIds" | "packageSecretTexts"
  >,
  session?: AdventureSession,
  context?: Pick<PreviewLeakageContext, "revealSecretIds">,
): HiddenLeakageFinding[] {
  const proposal = context?.revealSecretIds?.length
    ? previewRevealProposal(context.revealSecretIds)
    : undefined;
  return detectPackageFieldsLeakage([["root", text]], meta, session, proposal);
}

function actorEventSecretTexts(
  events: readonly { note: string; fact?: string }[] | undefined,
): string[] {
  if (!events) return [];
  return events.flatMap((event) =>
    event.fact ? [event.note, event.fact] : [event.note],
  );
}

export function proposedPackageSecretTexts(
  proposal?: AdventureTurnProposal,
): string[] {
  if (proposal?.kind !== "complete") return [];
  return [
    ...(proposal.packageEvents ?? []).map((event) => event.note),
    ...actorEventSecretTexts(proposal.actorEvents),
  ];
}

const scopedPackageTextGuards = new WeakMap<
  readonly string[],
  { readonly revealedKey: string; readonly guard: CompiledPackageTextGuard }
>();

function compiledScopedPackageTextGuard(
  meta: Pick<CommitMetadata, "packageGmOnlyText" | "packageSecretTexts">,
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
): CompiledPackageTextGuard {
  const rawPackageGmOnlyText = meta.packageGmOnlyText;
  if (!rawPackageGmOnlyText || rawPackageGmOnlyText.length === 0) {
    return EMPTY_TEXT_GUARD;
  }
  const revealedIds = authorisedRevealedSecretIds(
    session,
    proposal,
    meta.packageSecretTexts,
  );
  const revealedTexts = collectRevealedSecretTexts(
    revealedIds,
    session,
    meta.packageSecretTexts,
  );
  if (revealedTexts.size === 0) {
    return compilePackageTextGuard(rawPackageGmOnlyText);
  }
  const revealedKey = JSON.stringify([...revealedTexts].sort());
  const cached = scopedPackageTextGuards.get(rawPackageGmOnlyText);
  if (cached && cached.revealedKey === revealedKey) {
    return cached.guard;
  }
  const filtered = rawPackageGmOnlyText.filter(
    (text) => !revealedTexts.has(normalize(text)),
  );
  const guard = compilePackageTextGuard(filtered);
  scopedPackageTextGuards.set(rawPackageGmOnlyText, { revealedKey, guard });
  return guard;
}

function packageTextGuards(
  meta: Pick<CommitMetadata, "packageGmOnlyText" | "packageSecretTexts">,
  progressTextGuard: CompiledPackageTextGuard,
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
): readonly CompiledPackageTextGuard[] {
  const baseGuard = compiledScopedPackageTextGuard(meta, session, proposal);
  const proposedTexts = proposedPackageSecretTexts(proposal);
  const proposedGuard =
    proposedTexts.length > 0
      ? compilePackageTextGuard(proposedTexts)
      : EMPTY_TEXT_GUARD;
  return [baseGuard, progressTextGuard, proposedGuard].filter(
    (guard) => guard !== EMPTY_TEXT_GUARD,
  );
}

function detectPackageFieldsLeakage(
  fields: Array<[string, string]>,
  meta: Pick<
    CommitMetadata,
    "packageGmOnlyText" | "packageRecordIds" | "packageSecretTexts"
  >,
  session?: AdventureSession,
  proposal?: AdventureTurnProposal,
): HiddenLeakageFinding[] {
  const progress = progressGuardsFor(session?.packageProgress);
  return [
    ...packageTextLeakage(
      fields,
      packageTextGuards(meta, progress.textGuard, session, proposal),
    ),
    ...packageIdLeakage(fields, meta.packageRecordIds, progress.idGuard),
  ];
}

function packageTextLeakage(
  fields: Array<[string, string]>,
  guards: readonly CompiledPackageTextGuard[],
): HiddenLeakageFinding[] {
  if (guards.length === 0) return [];
  return fields.flatMap(([field, value]) => {
    const text = normalize(value);
    return guards.some((guard) => matchesPackageTextGuard(guard, text))
      ? [{ field, secretId: "pinned-package-text" }]
      : [];
  });
}

function packageIdLeakage(
  fields: Array<[string, string]>,
  packageRecordIds: CommitMetadata["packageRecordIds"],
  progressGuard: CompiledPackageIdGuard,
): HiddenLeakageFinding[] {
  const packageGuard = compilePackageIdGuard(packageRecordIds);
  if (packageGuard === EMPTY_ID_GUARD && progressGuard === EMPTY_ID_GUARD) {
    return [];
  }
  return fields.flatMap(([field, value]) =>
    matchesPackageIdGuard(packageGuard, value) ||
    matchesPackageIdGuard(progressGuard, value)
      ? [{ field, secretId: "pinned-package-id" }]
      : [],
  );
}
