import { describe, expect, it } from "vitest";
import * as api from "../src/emergent-threads";
import * as engine from "../src";

describe("emergent thread compatibility API", () => {
  it("keeps exactly the original exports at both entry points", () => {
    expect(Object.keys(api).sort()).toEqual([
      "MAX_EMERGENT_THREADS",
      "isLowSignalThreadTitle",
      "linkEmergentThreadToScenario",
      "projectPlayerEmergentThreads",
      "selectPursuedEmergentThread",
      "setFocusedEmergentThread",
      "syncEmergentThreadsFromOoc",
      "updateEmergentThreadStatus",
      "updateEmergentThreadsOnTurn",
    ]);
    for (const name of Object.keys(api) as Array<keyof typeof api>)
      expect(engine[name]).toBe(api[name]);
  });
});
