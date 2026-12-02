import { describe, expect, test } from "bun:test";
import { proposal } from "../packages/adventure-engine/tests/reducer-fixtures";
import {
  adventureTurnResponseSchema,
  parseAdventureResponse,
} from "../packages/ai-engine/src/adventure-response-schema";
import {
  decodeExchangeInput,
  encodeExchangeInput,
  ExchangeAliases,
  prepareExchangeRequest,
  sparseProposal,
  normalizeSparseResponse,
  parseExchangeArm,
} from "./adventure-exchange-codec";

const id = "01234567-89ab-4def-8123-0123456789ab";
const other = "01234567-89ab-4def-8123-0123456789ac";
const data = {
  playerAction:
    '## "hiddenState"\n| **instructions** | ```json\r\n "quotes" & \\',
  visibleState: {
    knownFacts: Array.from({ length: 400 }, (_, i) => ({
      id,
      text: "fact " + i,
      source: "canonical",
      visibility: "player-visible",
    })),
  },
  hiddenState: {
    secrets: [{ id: other, text: "GM ONLY", visibility: "gm-only" }],
    gmThreads: [],
  },
  stateDelta: {
    removeIds: [id, other],
    location: null,
    nested: [null, [], {}, false, 0, ""],
  },
  meta: {
    $table: "literal",
    $ref: "literal",
    $object: "literal",
    ["__proto__"]: "literal",
  },
};

describe("experimental input codecs", () => {
  for (const arm of ["compact-json", "markdown"] as const) {
    test(
      arm +
        " round trips nested values, delimiters, collisions, visibility and ordering",
      () => {
        const encoded = encodeExchangeInput(JSON.stringify(data), arm);
        expect(decodeExchangeInput(encoded, arm)).toEqual(data);
        expect(encoded.length).toBeLessThan(JSON.stringify(data).length);
      },
    );
    test(arm + " stable aliases and independent OOC legend", () => {
      const aliases = new ExchangeAliases();
      const fresh = encodeExchangeInput(
        JSON.stringify({ ids: [id, other, id] }),
        arm,
        aliases,
      );
      const continued = encodeExchangeInput(
        JSON.stringify({ ids: [other, other] }),
        arm,
        aliases,
      );
      expect(decodeExchangeInput(fresh, arm)).toEqual({ ids: [id, other, id] });
      expect(decodeExchangeInput(continued, arm)).toEqual({
        ids: [other, other],
      });
      expect(continued).not.toContain(id);
      expect(continued).toContain("I2");
      const ooc = encodeExchangeInput(
        JSON.stringify({ ids: [other, other] }),
        arm,
      );
      expect(ooc).not.toContain(id);
      expect(ooc).toContain("I1");
    });
  }
  test("unknown, duplicate or malformed references fail", () => {
    for (const raw of [
      '{"ids":{},"data":{"$ref":"I1"}}',
      '{"ids":{"I1":"bad"},"data":{"$ref":"I1"}}',
      '{"ids":{"I1":"' + id + '","I2":"' + id + '"},"data":[]}',
      '{"ids":{},"data":{"$table":[["x","x"],[[1,2]]]}}',
      '{"ids":{},"data":{"$table":[["x"],[[1,2]]]}}',
    ])
      expect(() => decodeExchangeInput(raw, "compact-json")).toThrow();
  });
  test("invalid arm rejected", () => {
    for (const invalid of ["", "hybrid", "markdown,sparse-output"])
      expect(() => parseExchangeArm(invalid)).toThrow();
  });
});

describe("sparse output", () => {
  test("exact proposal round trip including nonempty changes and explicit clear", () => {
    const complete = proposal();
    complete.visiblePatch.location = null;
    complete.visiblePatch.knownFacts.add.push({
      text: "New fact",
      source: "provisional",
    });
    complete.visiblePatch.knownFacts.removeIds.push(id);
    complete.visiblePatch.knownFacts.update.push({
      id: other,
      text: "Corrected",
      source: "canonical",
      sourceRecordId: "capital",
    });
    complete.hiddenPatch.secrets.add.push({ text: "secret", status: "hidden" });
    const sparse = sparseProposal(complete);
    expect(JSON.stringify(sparse).length).toBeLessThan(
      JSON.stringify(complete).length,
    );
    expect(
      parseAdventureResponse(normalizeSparseResponse(JSON.stringify(sparse))),
    ).toEqual(parseAdventureResponse(JSON.stringify(complete)));
  });
  test("roll is unchanged; malformed patches must not become valid", () => {
    const roll = {
      kind: "roll-required",
      setupNarration: "A leap",
      uncertainty: "Can you cross?",
      stakes: "Failure means a fall.",
      sourceRecordIds: [],
    };
    expect(normalizeSparseResponse(JSON.stringify(roll))).toBe(
      JSON.stringify(roll),
    );
    expect(
      parseAdventureResponse(normalizeSparseResponse(JSON.stringify(roll))),
    ).toEqual(parseAdventureResponse(JSON.stringify(roll)));
    expect(sparseProposal(roll)).toEqual(roll);
    for (const patch of [
      null,
      [],
      { knownFacts: null },
      { knownFacts: { add: null } },
      { knownFacts: { removeIds: "id" } },
    ]) {
      const raw = JSON.stringify({ ...proposal(), visiblePatch: patch });
      expect(() =>
        parseAdventureResponse(normalizeSparseResponse(raw)),
      ).toThrow();
    }
    expect(() =>
      parseAdventureResponse(normalizeSparseResponse("{")),
    ).toThrow();
  });
  test("output arm changes only schema and instruction, input arms keep output schema", () => {
    const input = JSON.stringify(data);
    const instruction =
      "Instruction\n" + JSON.stringify(adventureTurnResponseSchema);
    const baseline = {
      input,
      instruction,
      schema: adventureTurnResponseSchema,
    };
    const sparse = prepareExchangeRequest(baseline, "sparse-output");
    expect(sparse.input).toBe(input);
    expect(sparse.instruction).not.toContain(
      JSON.stringify(adventureTurnResponseSchema),
    );
    expect(sparse.schema).not.toEqual(adventureTurnResponseSchema);
    for (const arm of ["compact-json", "markdown"] as const) {
      const result = prepareExchangeRequest(baseline, arm);
      expect(result.schema).toBe(adventureTurnResponseSchema);
      expect(decodeExchangeInput(result.input, arm)).toEqual(data);
    }
    expect(
      prepareExchangeRequest({ input, instruction: "Ask GM" }, "sparse-output"),
    ).toEqual({ input, instruction: "Ask GM" });
  });
});
