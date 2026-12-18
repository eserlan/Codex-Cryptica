import { describe, expect, it, vi } from "vitest";
import { GeneratorEngineSpecialized } from "./generator-engine-specialized";

const clientManager = { getModel: vi.fn() };

describe("GeneratorEngineSpecialized world generation", () => {
  it("delegates its public generation methods to WorldGenerationService", async () => {
    const engine = new GeneratorEngineSpecialized(clientManager as never);
    const worldGeneration = (
      engine as unknown as {
        worldGeneration: Record<string, ReturnType<typeof vi.fn>>;
      }
    ).worldGeneration;
    const result = { title: "delegated" };
    const starSystem = vi
      .spyOn(worldGeneration, "generateStarSystem")
      .mockResolvedValue(result);
    const constellation = vi
      .spyOn(worldGeneration, "generateConstellation")
      .mockResolvedValue(result);
    const alienRace = vi
      .spyOn(worldGeneration, "generateAlienRace")
      .mockResolvedValue(result);
    const creature = vi
      .spyOn(worldGeneration, "generateCreature")
      .mockResolvedValue(result);

    await expect(engine.generateStarSystem()).resolves.toBe(result);
    await expect(engine.generateConstellation()).resolves.toBe(result);
    await expect(engine.generateAlienRace()).resolves.toBe(result);
    await expect(engine.generateCreature()).resolves.toBe(result);
    expect(starSystem).toHaveBeenCalledOnce();
    expect(constellation).toHaveBeenCalledOnce();
    expect(alienRace).toHaveBeenCalledOnce();
    expect(creature).toHaveBeenCalledOnce();
  });
});
