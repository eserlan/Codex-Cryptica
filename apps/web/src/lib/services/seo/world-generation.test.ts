import { describe, expect, it, vi } from "vitest";
import {
  QIRRU_CORRECTED,
  QIRRU_ORIGINAL,
} from "generator-engine/alien-race-prose.fixtures";
import { WorldGenerationService } from "./world-generation";

function createService() {
  const runModel =
    vi.fn<
      (
        systemInstruction: string,
        userMessage: string,
        generationConfig?: undefined,
        emitPreview?: boolean,
        signal?: AbortSignal,
      ) => Promise<string>
    >();
  const runWithAIFallback = vi.fn(
    async (
      useAI: boolean | undefined,
      aiAttempt: () => Promise<any>,
      local: () => any,
    ) => (useAI === false ? local() : aiAttempt()),
  );
  const service = new WorldGenerationService({
    runWithAIFallback,
    runModel,
    getSessionContext: () => "",
    recentInputs: () => [],
    recordInputs: vi.fn(),
    summarizeResolvedInputs: () => "",
    formatRecentInputsNote: () => "",
  });

  return { service, runModel, runWithAIFallback };
}

describe("WorldGenerationService", () => {
  it("adds a world-appropriate variation cue to a public AI generation", async () => {
    const { service, runModel } = createService();
    runModel.mockResolvedValue(
      JSON.stringify({
        title: "Caldera Nine",
        lore: "A quiet volcanic world.",
      }),
    );
    const output = await service.generateWorld({
      genre: "Hard Sci-Fi",
      worldType: "Volcanic",
      useAI: true,
    });
    expect(output.title).toBe("Caldera Nine");
    const prompt = runModel.mock.calls[0][1];
    expect(prompt).toContain("Optional creative variation:");
    expect(prompt).toContain("Volcanic");
    expect(prompt).toContain("those always take precedence");
  });

  it.each([
    [
      "star system",
      (service: WorldGenerationService) =>
        service.generateStarSystem({ useAI: true }),
    ],
    [
      "constellation",
      (service: WorldGenerationService) =>
        service.generateConstellation({ useAI: true }),
    ],
    [
      "night sky",
      (service: WorldGenerationService) =>
        service.generateConstellation({ mode: "night-sky", useAI: true }),
    ],
    [
      "alien species",
      (service: WorldGenerationService) =>
        service.generateAlienRace({ useAI: true }),
    ],
  ])("adds a variation cue to %s generation", async (_name, generate) => {
    const { service, runModel } = createService();
    runModel.mockRejectedValue(new Error("offline"));
    await expect(generate(service)).rejects.toThrow("offline");
    expect(runModel.mock.calls[0][1]).toContain("Optional creative variation:");
  });

  describe("staged alien race", () => {
    function sectionsOf(draft: { content: string; lore: string }) {
      const out: Record<string, string> = {};
      for (const chunk of `${draft.content}\n${draft.lore}`
        .split(/^## /m)
        .slice(1)) {
        const newline = chunk.indexOf("\n");
        out[chunk.slice(0, newline).trim()] = chunk.slice(newline + 1).trim();
      }
      return out;
    }
    const clean = sectionsOf(QIRRU_CORRECTED);
    const names = Object.keys(clean);
    const pick = (from: number, to?: number) =>
      Object.fromEntries(names.slice(from, to).map((n) => [n, clean[n]]));
    const stageReplies = [
      JSON.stringify({
        title: "Qirru",
        summary: "They pass unfinished questions between generations.",
        sections: pick(0, 5),
        visualCues: [
          "chitinous-exoskeleton",
          "six-limbs",
          "four-forward-manipulator-arms",
          "two-rear-swimming-paddles",
          "flank-gill-combs-beneath-plates",
          "ocean-world-reefs",
        ],
      }),
      JSON.stringify({ sections: pick(5, 8) }),
      JSON.stringify({ labels: ["ocean-world"], sections: pick(8) }),
      JSON.stringify({ issues: [] }),
    ];

    it("writes the species in stages through the real staged route", async () => {
      const { service, runModel } = createService();
      for (const reply of stageReplies) runModel.mockResolvedValueOnce(reply);
      const onProgress = vi.fn();
      const output = await service.generateAlienRace({
        useAI: true,
        onProgress,
      });
      expect(output.title).toBe("Qirru");
      expect(output.lore).toContain("Tsi'ahlo");
      expect(runModel).toHaveBeenCalledTimes(4);
      expect(runModel.mock.calls[0][1]).toContain("stage 1 of 3");
      // The shared banned names are not campaign names.
      expect(runModel.mock.calls[0][1]).not.toContain(
        "campaign-specific names",
      );
      expect(onProgress).toHaveBeenLastCalledWith(
        expect.arrayContaining([
          expect.objectContaining({ id: "coherence", status: "done" }),
        ]),
      );
    });

    it("falls back to the one-pass prompt when a stage stays unusable", async () => {
      const { service, runModel } = createService();
      runModel
        .mockResolvedValueOnce("not json")
        .mockResolvedValueOnce("still not json")
        .mockResolvedValueOnce(
          JSON.stringify({
            title: "Qirru",
            content: QIRRU_ORIGINAL.content,
            lore: QIRRU_ORIGINAL.lore,
          }),
        );
      const output = await service.generateAlienRace({ useAI: true });
      expect(output.title).toBe("Qirru");
      expect(runModel).toHaveBeenCalledTimes(3);
      expect(runModel.mock.calls[2][1]).toContain(
        "Before returning, run a consistency pass:",
      );
    });

    it("skips the stages when staged is false", async () => {
      const { service, runModel } = createService();
      runModel.mockResolvedValueOnce(
        JSON.stringify({
          title: "Qirru",
          content: QIRRU_CORRECTED.content,
          lore: QIRRU_CORRECTED.lore,
        }),
      );
      await service.generateAlienRace({ useAI: true, staged: false });
      expect(runModel).toHaveBeenCalledTimes(1);
      expect(runModel.mock.calls[0][1]).not.toContain("stage 1 of 3");
    });

    it("rethrows cancellation instead of falling back to one pass", async () => {
      const { service, runModel } = createService();
      const controller = new AbortController();
      runModel.mockImplementationOnce(async () => {
        controller.abort();
        return stageReplies[0]!;
      });
      await expect(
        service.generateAlienRace({
          useAI: true,
          signal: controller.signal,
        }),
      ).rejects.toMatchObject({ name: "AbortError" });
      expect(runModel).toHaveBeenCalledTimes(1);
    });

    it("passes the signal to every model call", async () => {
      const { service, runModel } = createService();
      for (const reply of stageReplies) runModel.mockResolvedValueOnce(reply);
      const controller = new AbortController();
      await service.generateAlienRace({
        useAI: true,
        signal: controller.signal,
      });
      for (const call of runModel.mock.calls) {
        expect(call[4]).toBe(controller.signal);
      }
    });
  });

  it("does not call the model for local alien generation", async () => {
    const { service, runModel } = createService();
    await service.generateAlienRace({ useAI: false });
    expect(runModel).not.toHaveBeenCalled();
  });

  it("keeps local world generation offline-first", async () => {
    const { service, runModel, runWithAIFallback } = createService();

    const output = await service.generateWorld({
      worldType: "Ocean World",
      habitability: "Earthlike",
      civilisation: "Colony",
      genre: "Hard Sci-Fi",
      useAI: false,
    });

    expect(output.type).toBe("location");
    expect(output.content).toContain("## World Profile");
    expect(runWithAIFallback).toHaveBeenCalledOnce();
    expect(runModel).not.toHaveBeenCalled();
  });

  it("selects the night-sky workflow for constellation generation", async () => {
    const { service, runModel, runWithAIFallback } = createService();

    const output = await service.generateConstellation({
      mode: "night-sky",
      useAI: false,
    });

    expect(output.type).toBe("note");
    expect(output.content).toContain("## Core Concept");
    expect(runWithAIFallback).toHaveBeenCalledOnce();
    expect(runModel).not.toHaveBeenCalled();
  });
});
