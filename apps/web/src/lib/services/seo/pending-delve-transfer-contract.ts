import { z } from "zod";
import { ImportDraftSchema, type ImportDraft } from "./import-draft.js";

export const PENDING_DELVE_CANVAS_KEY = "__codex_pending_canvas";

export const PendingDelveTransferSchema = z.object({
  version: z.literal(1),
  canvas: z.record(z.string(), z.unknown()),
  sourceEntity: ImportDraftSchema,
  sourceEntityId: z.string().optional(),
});

export type PendingDelveTransfer = z.infer<typeof PendingDelveTransferSchema>;

export function createPendingDelveTransfer(
  canvas: unknown,
  sourceEntity: ImportDraft,
): PendingDelveTransfer {
  return PendingDelveTransferSchema.parse({
    version: 1,
    canvas,
    sourceEntity: {
      ...sourceEntity,
      type: sourceEntity.type || "location",
      kind: sourceEntity.kind || "dungeon",
    },
  });
}
