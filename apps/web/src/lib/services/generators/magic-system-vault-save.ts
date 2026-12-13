/**
 * Magic System Generator (#5694) — in-app vault save.
 * Applies user choices (save/skip institution, save/skip resource, collision
 * renames, source link) and persists linked editable entities with full
 * rollback on error or abort.
 */

import type {
  MagicSystemEntityDraft,
  MagicSystemSavePlan,
} from "generator-engine/public-magic-system";
import {
  assertNotAborted,
  createdEntityId,
  renameOccurrences,
  rollbackCreatedEntities,
  type MultiEntityVaultGateway,
} from "./vault-save-helpers";

export type MagicSystemVaultGateway = MultiEntityVaultGateway<
  "note" | "faction" | "item"
>;

export interface MagicSystemSaveChoices {
  saveInstitution?: boolean;
  saveResource?: boolean;
  renames?: {
    system?: string;
    institution?: string;
    resource?: string;
  };
  sourceTicked?: boolean;
  sourceLabel?: string;
  signal?: AbortSignal;
}

export interface MagicSystemVaultSaveResult {
  systemId: string;
  institutionId?: string;
  resourceId?: string;
}

const INCOMPLETE_ROLLBACK_MESSAGE =
  "Magic system save failed and rollback was incomplete; one or more created records may remain in the vault.";

export function applyMagicSystemChoices(
  plan: MagicSystemSavePlan,
  choices: MagicSystemSaveChoices,
): MagicSystemSavePlan {
  const nextSystemTitle = choices.renames?.system?.trim() || plan.system.title;
  const nextInstitutionTitle =
    choices.renames?.institution?.trim() || plan.institution.draft.title;
  const nextResourceTitle =
    choices.renames?.resource?.trim() || plan.resource.draft.title;

  const rewriteText = (text: string) =>
    renameOccurrences(
      renameOccurrences(
        renameOccurrences(text, plan.system.title, nextSystemTitle),
        plan.institution.draft.title,
        nextInstitutionTitle,
      ),
      plan.resource.draft.title,
      nextResourceTitle,
    );

  return {
    system: {
      ...plan.system,
      title: nextSystemTitle,
      content: rewriteText(plan.system.content),
      lore: rewriteText(plan.system.lore),
    },
    institution: {
      ...plan.institution,
      ticked: choices.saveInstitution ?? plan.institution.ticked,
      draft: {
        ...plan.institution.draft,
        title: nextInstitutionTitle,
        content: rewriteText(plan.institution.draft.content),
        lore: rewriteText(plan.institution.draft.lore),
      },
    },
    resource: {
      ...plan.resource,
      ticked: choices.saveResource ?? plan.resource.ticked,
      draft: {
        ...plan.resource.draft,
        title: nextResourceTitle,
        content: rewriteText(plan.resource.draft.content),
        lore: rewriteText(plan.resource.draft.lore),
      },
    },
    source: plan.source
      ? {
          ...plan.source,
          ticked: choices.sourceTicked ?? plan.source.ticked,
          label: choices.sourceLabel?.trim() || plan.source.label,
        }
      : undefined,
  };
}

async function persistLinkedRecord(
  vault: MagicSystemVaultGateway,
  created: string[],
  systemId: string,
  draft: MagicSystemEntityDraft,
  linkLabel: string,
  signal?: AbortSignal,
): Promise<string> {
  const entityType =
    draft.type === "faction"
      ? "faction"
      : draft.type === "item"
        ? "item"
        : "note";
  const recordId = createdEntityId(
    await vault.createEntity(entityType, draft.title, {
      content: draft.content,
      lore: draft.lore,
      labels: draft.labels,
      status: "active",
    }),
  );
  created.push(recordId);
  await vault.addConnection(systemId, recordId, linkLabel, linkLabel);
  assertNotAborted(signal);
  return recordId;
}

export async function saveMagicSystemToVault(
  plan: MagicSystemSavePlan,
  vault: MagicSystemVaultGateway,
  choices: MagicSystemSaveChoices = {},
): Promise<MagicSystemVaultSaveResult> {
  const resolved = applyMagicSystemChoices(plan, choices);
  assertNotAborted(choices.signal);

  const created: string[] = [];
  try {
    const systemId = createdEntityId(
      await vault.createEntity("note", resolved.system.title, {
        kind: resolved.system.kind ?? "magic-system",
        content: resolved.system.content,
        lore: resolved.system.lore,
        labels: resolved.system.labels,
        status: "active",
      }),
    );
    created.push(systemId);
    assertNotAborted(choices.signal);

    const institutionId = resolved.institution.ticked
      ? await persistLinkedRecord(
          vault,
          created,
          systemId,
          resolved.institution.draft,
          resolved.institution.link,
          choices.signal,
        )
      : undefined;

    const resourceId = resolved.resource.ticked
      ? await persistLinkedRecord(
          vault,
          created,
          systemId,
          resolved.resource.draft,
          resolved.resource.link,
          choices.signal,
        )
      : undefined;

    if (resolved.source?.ticked && resolved.source.entityId !== systemId) {
      await vault.addConnection(
        systemId,
        resolved.source.entityId,
        resolved.source.label,
      );
    }

    return { systemId, institutionId, resourceId };
  } catch (err) {
    return rollbackCreatedEntities(
      vault,
      created,
      err,
      "magic system save",
      INCOMPLETE_ROLLBACK_MESSAGE,
    );
  }
}
