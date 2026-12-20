/**
 * Structure-stage replies from a live evaluation of the adventure generator
 * (gpt-6-luna at low effort, 5 runs per scale, 2026-12-20), with prose trimmed
 * to a few words. Each run lists the model's first reply and, when it was
 * asked again, its second. Used to check the skeleton rules against what the
 * model really draws (#6119).
 */
import type { AdventureScaleId } from "./adventure-scale";
import runs from "./adventure-live-skeletons.fixtures.json";

export interface LiveStructureRun {
  run: string;
  scale: AdventureScaleId;
  replies: unknown[];
}

export const LIVE_STRUCTURE_RUNS = runs as LiveStructureRun[];
