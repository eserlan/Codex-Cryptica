import type { mapDraftToFields } from "./mapping";
import type { EntityPatch, ExistingEntityFields } from "./ports";
import {
  findPrivacyChanges,
  isHidingLabel,
  privacyChangeWithheldWarning,
  withoutRevealingLabels,
  type PrivacyChange,
} from "./privacy-changes";
import type { ImportReport } from "./report";
import type { PreviewItem } from "./session";

const union = (a: string[] = [], b: string[] = []) => [
  ...new Set([...a, ...b]),
];

/** Reports, and returns, the privacy changes the review didn't confirm. */
function withholdUnconfirmed(
  item: PreviewItem,
  fields: ReturnType<typeof mapDraftToFields>,
  existing: ExistingEntityFields | undefined,
  report: ImportReport,
): Set<PrivacyChange> {
  const confirmed = item.confirmedPrivacyChanges ?? [];
  const withheld = findPrivacyChanges(fields, existing).filter(
    (change) => !confirmed.includes(change),
  );
  for (const change of withheld) {
    report.warnings.push(
      privacyChangeWithheldWarning(fields.title, change, item.sourceRef),
    );
  }
  return new Set(withheld);
}

/**
 * FR-015/FR-016 field-class rules: title/content/dates replace;
 * labels/aliases union with the existing entity; category is never sent
 * (a mismatch is reported instead of silently changing it); parent is
 * left to the later resolution pass, same as on create.
 *
 * GM Notes and visibility are sent only when the package has them. A change
 * to GM-only data that the review didn't confirm is left out and reported,
 * and the rest of the update goes ahead (#6679).
 */
export function buildCifUpdatePatch(
  item: PreviewItem,
  fields: ReturnType<typeof mapDraftToFields>,
  existing: ExistingEntityFields | undefined,
  report: ImportReport,
): EntityPatch {
  if (existing && existing.type !== fields.type) {
    report.warnings.push({
      code: "cif.kind-changed",
      message: `"${item.sourceRef}" was previously imported as "${existing.type}" and this package now describes it as "${fields.type}". The category was left unchanged; update it manually if needed.`,
      ref: item.sourceRef,
    });
  }

  const withheld = withholdUnconfirmed(item, fields, existing, report);

  const patch: EntityPatch = {
    title: fields.title,
    content: fields.content,
    startDate: fields.startDate,
    endDate: fields.endDate,
  };
  const keepNotes =
    withheld.has("replace-gm-notes") || withheld.has("clear-gm-notes");
  if (fields.lore !== undefined && !keepNotes) patch.lore = fields.lore;
  if (fields.visibility && !withheld.has("reveal")) {
    patch.visibility = fields.visibility;
  }
  // Unreadable lists can't be merged, and replacing them could drop a
  // "hidden" label.
  if (existing) {
    const labels = withheld.has("reveal")
      ? withoutRevealingLabels(fields.labels)
      : fields.labels;
    // Left in place, a "hidden" label would undo a reveal that was confirmed.
    const isRevealed =
      item.confirmedPrivacyChanges?.includes("reveal") &&
      findPrivacyChanges(fields, existing).includes("reveal");
    const kept = isRevealed
      ? existing.labels?.filter((label) => !isHidingLabel(label))
      : existing.labels;
    patch.labels = union(kept, labels);
    patch.aliases = union(existing.aliases, fields.aliases);
  }
  return patch;
}
