import { z } from "zod";
import { id } from "./schema-primitives";

const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const sourceIds = z.array(id).max(24);
const sections = z
  .object({
    state: count,
    anchors: count,
    relevant: count,
    transcript: count,
    director: count,
    package: count,
    action: count,
    repair: count,
  })
  .strict();

export const retrievalDiagnosticsSchema = z
  .object({
    purpose: z.enum([
      "opening",
      "action",
      "roll-resolution",
      "background",
      "ooc",
    ]),
    search: z.enum(["not-run", "empty", "returned", "failed"]),
    failure: z.enum(["lookup", "unavailable", "budget"]).optional(),
    queryChars: count.optional(),
    scenarioQueryChars: count.optional(),
    candidates: z
      .array(
        z
          .object({
            recordId: id,
            origin: z.enum([
              "search",
              "world-entry",
              "scenario-anchor",
              "required",
            ]),
            rank: count.optional(),
            linkedBy: z
              .enum(["selected", "character", "location", "neighbor"])
              .optional(),
            applicability: z
              .enum([
                "established",
                "historical",
                "future",
                "uncertain",
                "contradictory",
              ])
              .optional(),
            rawContentChars: count.optional(),
            rawLoreChars: count.optional(),
            disposition: z.enum([
              "selected",
              "already-anchored",
              "limit",
              "filtered",
              "unavailable",
            ]),
          })
          .strict(),
      )
      .max(96),
    selected: sourceIds,
    selectedSources: z
      .array(
        z
          .object({
            recordId: id,
            contentChars: count,
            loreChars: count,
            gmOnly: z.literal(true).optional(),
          })
          .strict(),
      )
      .max(24),
    candidateCount: count,
  })
  .strict();

export const contextDiagnosticsSchema = z
  .object({
    version: z.literal(1),
    logicalInputChars: count,
    behaviorChars: count,
    logicalSections: sections,
    validationRetry: z.boolean(),
    attempts: z
      .array(
        z
          .object({
            transport: z.enum([
              "interaction-stream",
              "interaction-buffered",
              "stateless-stream",
              "stateless-buffered",
            ]),
            mode: z.enum(["full", "delta"]),
            repair: z.boolean(),
            inputChars: count,
            systemInstructionChars: count,
            responseSchemaChars: count,
            /** Local SDK/proxy call envelope, not HTTP bytes or provider context size. */
            envelopeChars: count,
            sections,
            delivered: sourceIds,
            logicalSourceChars: count,
            retainedSourceChars: count,
            omittedSourceChars: count.optional(),
            omissions: z
              .array(
                z
                  .object({
                    recordId: id,
                    reason: z.enum([
                      "budget-or-selection",
                      "ooc-hidden",
                      "unknown",
                    ]),
                  })
                  .strict(),
              )
              .max(24),
            truncatedSourceIds: sourceIds,
            retained: sourceIds,
            omitted: sourceIds,
            latencyMs: count,
            status: z.enum(["returned", "failed"]),
            usage: z
              .object({
                inputTokens: count.optional(),
                outputTokens: count.optional(),
                cachedInputTokens: count.optional(),
                reasoningTokens: count.optional(),
              })
              .strict()
              .optional(),
          })
          .strict(),
      )
      .max(8),
    attemptCount: count,
    retrieval: retrievalDiagnosticsSchema.optional(),
  })
  .strict();

export type RetrievalDiagnostics = z.infer<typeof retrievalDiagnosticsSchema>;
export type ContextDiagnostics = z.infer<typeof contextDiagnosticsSchema>;
export type ContextAttempt = ContextDiagnostics["attempts"][number];
export type ContextUsage = NonNullable<ContextAttempt["usage"]>;
