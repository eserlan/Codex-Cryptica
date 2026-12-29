import type { EntityImageProvenance, UpdateEntityImageInput } from "schema";
import type { StagedTransferPayload } from "chat-bridge-engine";
import { sameProvenance } from "./chat-bridge-images-state";

function resolveReplacementProvenance(
  command: UpdateEntityImageInput,
  staged: StagedTransferPayload,
): { provenance: EntityImageProvenance; provenanceReset: boolean } {
  if (command.provenance && !command.clearProvenance) {
    return {
      provenance: {
        ...command.provenance,
        sourceSha256: staged.asset.sourceSha256,
      },
      provenanceReset: false,
    };
  }
  return {
    provenance: { kind: "unknown", sourceSha256: staged.asset.sourceSha256 },
    provenanceReset: true,
  };
}

function resetProvenance(previous: EntityImageProvenance | undefined) {
  if (!previous) return { provenance: undefined, provenanceReset: false };
  const provenance: EntityImageProvenance = {
    kind: "unknown",
    ...(previous.sourceSha256 ? { sourceSha256: previous.sourceSha256 } : {}),
  };
  return { provenance, provenanceReset: !sameProvenance(previous, provenance) };
}

function mergeProvenance(
  previous: EntityImageProvenance | undefined,
  incoming: NonNullable<UpdateEntityImageInput["provenance"]>,
): EntityImageProvenance {
  const keepNotes =
    incoming.kind === previous?.kind && previous.internalNotes !== undefined;
  return {
    ...incoming,
    ...(previous?.sourceSha256 ? { sourceSha256: previous.sourceSha256 } : {}),
    ...(keepNotes ? { internalNotes: previous.internalNotes } : {}),
  };
}

function resolveMetadataOnlyProvenance(
  previous: EntityImageProvenance | undefined,
  command: UpdateEntityImageInput,
): { provenance?: EntityImageProvenance; provenanceReset: boolean } {
  if (command.clearProvenance === true) return resetProvenance(previous);
  return {
    provenance: command.provenance
      ? mergeProvenance(previous, command.provenance)
      : previous && { ...previous },
    provenanceReset: false,
  };
}

export function resolveUpdatedProvenance(
  previous: EntityImageProvenance | undefined,
  command: UpdateEntityImageInput,
  staged: StagedTransferPayload | undefined,
): { provenance?: EntityImageProvenance; provenanceReset: boolean } {
  return staged
    ? resolveReplacementProvenance(command, staged)
    : resolveMetadataOnlyProvenance(previous, command);
}
