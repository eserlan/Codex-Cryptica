/**
 * Progressive Horizon Expansion Orchestrator & Canvas Synthesis (Phase 2).
 */

import { parseFencedJson } from "../llm-response-utils";
import { type Rng, defaultRng } from "../random-utils";
import { throwIfAborted } from "../staged-runtime";
import {
  buildHorizonExpandPrompt,
  buildHorizonRepairPrompt,
  sanitizePartyChoices,
} from "./adventure-horizon-prompts";
import {
  expandAdventureHorizonLocal,
  resolveExpansionTargets,
} from "./adventure-horizon-local";
import { applyAiExpansionPatch, type Json } from "./adventure-horizon-patch";
import { renderAdventureScenarioToOutput } from "./adventure-scenario-renderer";
export { synthesizeScenarioDocumentFromCanvas } from "./adventure-horizon-canvas";
import type {
  AdventureExpandResult,
  AdventureExpandTarget,
  AdventureScenarioDocument,
} from "./adventure-scenario-types";

export interface ExpandAdventureHorizonOptions {
  useAI?: boolean;
  partyChoices?: string;
  signal?: AbortSignal;
  complete?: (
    systemInstruction: string,
    userMessage: string,
  ) => Promise<string>;
  rng?: Rng;
  now?: () => number;
}

function isAbortError(error: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return error instanceof DOMException && error.name === "AbortError";
}

async function attemptAiHorizonExpansion(params: {
  doc: AdventureScenarioDocument;
  target: AdventureExpandTarget;
  targetIds: string[];
  targetClimaxIds: string[];
  choices: string;
  complete: NonNullable<ExpandAdventureHorizonOptions["complete"]>;
  signal: AbortSignal | undefined;
  now: () => number;
}): Promise<{ result?: AdventureExpandResult; errorSummary: string }> {
  const {
    doc,
    target,
    targetIds,
    targetClimaxIds,
    choices,
    complete,
    signal,
    now,
  } = params;
  const { systemInstruction, userMessage } = buildHorizonExpandPrompt(
    doc,
    target,
    choices,
  );
  let lastErrors: string[] = [];
  let rawDraft = "";

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const msg =
        attempt === 0
          ? userMessage
          : buildHorizonRepairPrompt(doc, target, lastErrors, rawDraft);
      rawDraft = await complete(systemInstruction, msg);
      throwIfAborted(signal);

      const parsed = parseFencedJson<Json>(rawDraft);
      const { candidate, errors } = applyAiExpansionPatch(
        doc,
        target,
        targetIds,
        targetClimaxIds,
        parsed,
        choices,
        now,
      );
      if (errors.length === 0) {
        return {
          result: {
            document: candidate,
            output: renderAdventureScenarioToOutput(candidate),
            expandedNodeIds: [...targetIds, ...targetClimaxIds],
            warnings: [],
            aiFallback: false,
          },
          errorSummary: "",
        };
      }
      lastErrors = errors;
    } catch (error) {
      if (isAbortError(error, signal)) throw error;
      lastErrors = [
        error instanceof Error
          ? error.message
          : "Invalid AI expansion response",
      ];
    }
  }
  return { errorSummary: lastErrors[0] ?? "unavailable" };
}

/**
 * Expand one Horizon node, climax set-piece, or an entire Act, with 1 AI
 * repair pass and deterministic offline fallback.
 */
export async function expandAdventureHorizonTarget(
  doc: AdventureScenarioDocument,
  target: AdventureExpandTarget,
  options: ExpandAdventureHorizonOptions = {},
): Promise<AdventureExpandResult> {
  const signal = options.signal;
  throwIfAborted(signal);

  const {
    nodes: targetNodes,
    climaxes: targetClimaxes,
    warning,
  } = resolveExpansionTargets(doc, target);
  if (targetNodes.length === 0 && targetClimaxes.length === 0) {
    return {
      document: doc,
      output: renderAdventureScenarioToOutput(doc),
      expandedNodeIds: [],
      warnings: warning ? [warning] : [],
      aiFallback: false,
    };
  }

  const targetIds = targetNodes.map((n) => n.id);
  const targetClimaxIds = targetClimaxes.map((c) => c.id);
  const rng = options.rng ?? defaultRng;
  const now = options.now ?? Date.now;
  const choices = sanitizePartyChoices(options.partyChoices);

  if (!options.useAI || !options.complete) {
    return expandAdventureHorizonLocal(doc, target, choices, rng, now);
  }

  const aiOutcome = await attemptAiHorizonExpansion({
    doc,
    target,
    targetIds,
    targetClimaxIds,
    choices,
    complete: options.complete,
    signal,
    now,
  });
  if (aiOutcome.result) return aiOutcome.result;

  const localResult = expandAdventureHorizonLocal(
    doc,
    target,
    choices,
    rng,
    now,
  );
  return {
    ...localResult,
    aiFallback: true,
    warnings: [
      `AI expansion fell back to local tables (${aiOutcome.errorSummary}).`,
      ...localResult.warnings,
    ],
  };
}
