/** Offline benchmark over the actual baseline transport requests. No provider calls. */
import { execFileSync } from "node:child_process";
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { AdventureTurnGenerationRequest } from "../packages/ai-engine/src/adventure-generation.types";
import { parseAdventureResponse } from "../packages/ai-engine/src/adventure-response-schema";
import {
  writeContextBaseline,
  type BaselineCapture,
} from "./adventure-context-baseline";
import {
  decodeExchangeInput,
  ExchangeAliases,
  EXCHANGE_ARMS,
  normalizeSparseResponse,
  prepareExchangeRequest,
  sparseProposal,
  type ExchangeArm,
} from "./adventure-exchange-codec";

function verifyInput(input: string, original: string, arm: ExchangeArm): void {
  if (arm === "baseline" || arm === "sparse-output") return;
  if (!isDeepStrictEqual(decodeExchangeInput(input, arm), JSON.parse(original)))
    throw new Error("Input projection changed: " + arm);
}

function responseForArm(
  capture: BaselineCapture,
  isTurn: boolean,
  arm: ExchangeArm,
): string {
  if (!isTurn || arm !== "sparse-output") return capture.response;
  const response = JSON.stringify(sparseProposal(JSON.parse(capture.response)));
  if (
    !isDeepStrictEqual(
      parseAdventureResponse(normalizeSparseResponse(response)),
      parseAdventureResponse(capture.response),
    )
  )
    throw new Error("Output proposal changed");
  return response;
}

function registryFor(
  aliases: Map<string, ExchangeAliases>,
  key: string,
): ExchangeAliases {
  const registry = aliases.get(key) ?? new ExchangeAliases();
  aliases.set(key, registry);
  return registry;
}

function measureCapture(
  capture: BaselineCapture,
  aliases: Map<string, ExchangeAliases>,
  name: string,
) {
  return EXCHANGE_ARMS.map((arm) => {
    const prepared = prepareExchangeRequest(
      capture,
      arm,
      registryFor(aliases, name + ":" + arm),
    );
    verifyInput(prepared.input, capture.input, arm);
    return {
      arm,
      inputChars: prepared.input.length,
      systemInstructionChars: prepared.instruction.length,
      responseSchemaChars:
        prepared.schema === undefined
          ? 0
          : JSON.stringify(prepared.schema).length,
      syntheticResponseChars: responseForArm(
        capture,
        name !== "ask-gm-capital",
        arm,
      ).length,
      projectionEquivalent: true,
    };
  });
}

export async function writeExchangeBenchmark(
  output: string,
  model: string,
  directorEnabled: boolean,
  imported: AdventureTurnGenerationRequest,
) {
  const aliases = new Map<string, ExchangeAliases>();
  const results: Array<{
    name: string;
    mode: string;
    arms: ReturnType<typeof measureCapture>;
  }> = [];
  await writeContextBaseline(
    output,
    model,
    directorEnabled,
    imported,
    (name, mode, capture) => {
      results.push({
        name,
        mode,
        arms: measureCapture(capture, aliases, name),
      });
    },
  );
  const report = {
    schemaVersion: 1,
    commit: execFileSync("git", ["rev-parse", "HEAD"], {
      encoding: "utf8",
    }).trim(),
    model,
    directorEnabled,
    reasoningEffort: "low",
    measurement:
      "Exact submitted string lengths; synthetic output length; not provider token counts.",
    providerUsage: null,
    adoption: "not-proven",
    combinedArm: "deferred until independent provider-backed gates pass",
    results,
  };
  await writeFile(
    resolve(output, "exchange-benchmark.json"),
    JSON.stringify(report, null, 2) + "\n",
  );
  console.log("Wrote " + resolve(output, "exchange-benchmark.json"));
}
