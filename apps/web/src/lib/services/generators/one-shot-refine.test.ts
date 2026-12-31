import { describe, expect, it, vi } from "vitest";
import {
  generateOneShotLocal,
  ONE_SHOT_STAGE_GENERATION_CONFIG,
  type OneShotAdventure,
} from "generator-engine";
import { inAppAiGeneratorGateway } from "#lib/components/generators/campaign-generator-service.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import {
  OneShotRefineService,
  oneShotRefineService,
  refineOneShotPart,
} from "./one-shot-refine";

function seeded(seed = 31) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

function makeAdventure(): OneShotAdventure {
  return generateOneShotLocal(
    {
      durationHours: 3,
      genre: "Classic Fantasy",
      emphasis: "Investigation / mystery",
      premise: "A signal fire vanishes on the headland.",
    },
    seeded(),
  ).oneShot!;
}

describe("OneShotRefineService / refineOneShotPart", () => {
  it("calls gateway with disableVaultTools: true, 16384 token config, and AbortSignal, returning aiFallback: false", async () => {
    const adventure = makeAdventure();
    const scene = adventure.scenes[1]!;
    const controller = new AbortController();
    const complete = vi.fn(async () =>
      JSON.stringify({
        situation:
          "Fog rolls across the flooded seawall while lanterns flicker.",
        approaches: ["Bribe the dock watch", "Swim through the sluice gate"],
        challenge: {
          type: "social",
          description: "Convince the watch captain to open the gate.",
          success:
            "Offer the harbourmaster's brass seal or prove the storm tide.",
          otherApproaches: [
            "Climb the wet pilings",
            "Slip past during bell shift",
          ],
          opposition: "Two tired watchmen with crossbows.",
          failForward:
            "They raise an alarm, forcing a dash through the lower lock.",
        },
        outcomes: ["The party reaches the headland causeway."],
      }),
    );

    const result = await refineOneShotPart(
      adventure,
      { kind: "scene", id: scene.id },
      {
        useAI: true,
        instruction: "Make the watch captain bribable.",
        signal: controller.signal,
        requestVaultId: "vault-1",
      },
      {
        gateway: { complete },
        getAIPolicy: () => ({ isEnabled: true, isAvailable: true }),
        getActiveVaultId: () => "vault-1",
      },
    );

    expect(complete).toHaveBeenCalledOnce();
    const [prompt, system, options] = complete.mock.calls[0]!;
    expect(prompt).toContain("Make the watch captain bribable.");
    expect(system).toContain("experienced game master");
    expect(options).toEqual({
      generationConfig: { ...ONE_SHOT_STAGE_GENERATION_CONFIG },
      disableVaultTools: true,
      interaction: undefined,
      signal: controller.signal,
    });
    expect(options?.generationConfig?.maxOutputTokens).toBe(16384);
    expect(result.aiFallback).toBe(false);
    expect(result.adventure.scenes[1]!.situation).toContain("flooded seawall");
    expect(result.adventure.scenes[1]!.minutes).toBe(scene.minutes);
  });

  it("falls back to local regeneration with aiFallback: true when AI fails without custom instruction", async () => {
    const adventure = makeAdventure();
    const npc = adventure.npcs[0]!;
    const complete = vi.fn(async () => {
      throw new Error("gateway offline");
    });

    const result = await refineOneShotPart(
      adventure,
      { kind: "npc", id: npc.id },
      { useAI: true, requestVaultId: "vault-1" },
      {
        gateway: { complete },
        getAIPolicy: () => ({ isEnabled: true, isAvailable: true }),
        getActiveVaultId: () => "vault-1",
      },
    );

    expect(complete).toHaveBeenCalledOnce();
    expect(result.aiFallback).toBe(true);
    expect(result.adventure.npcs[0]!.id).toBe(npc.id);
    expect(result.adventure.npcs[0]!.name).toBe(npc.name);
  });

  it("preserves the adventure unchanged and warns when an instructed AI call fails", async () => {
    const adventure = makeAdventure();
    const scene = adventure.scenes[1]!;
    const complete = vi.fn(async () => {
      throw new Error("upstream 503");
    });

    const result = await refineOneShotPart(
      adventure,
      { kind: "scene", id: scene.id },
      {
        useAI: true,
        instruction: "Add a secret smuggling tunnel",
        requestVaultId: "vault-1",
      },
      {
        gateway: { complete },
        getAIPolicy: () => ({ isEnabled: true, isAvailable: true }),
        getActiveVaultId: () => "vault-1",
      },
    );

    expect(result.adventure).toBe(adventure);
    expect(result.aiFallback).toBe(true);
    expect(result.warnings[0]).toMatch(/nothing was changed/i);
  });

  it("skips gateway calls when AI policy is disabled or unavailable", async () => {
    const adventure = makeAdventure();
    const complete = vi.fn();
    const service = new OneShotRefineService({
      gateway: { complete },
      getAIPolicy: () => ({ isEnabled: false, isAvailable: true }),
      getActiveVaultId: () => "vault-1",
    });

    const regen = await service.refinePart(
      adventure,
      { kind: "scene", id: adventure.scenes[1]!.id },
      { useAI: true },
    );
    expect(complete).not.toHaveBeenCalled();
    expect(regen.aiFallback).toBe(true);

    const instructed = await service.refinePart(
      adventure,
      { kind: "scene", id: adventure.scenes[1]!.id },
      { useAI: true, instruction: "Make it darker" },
    );
    expect(instructed.adventure).toBe(adventure);
    expect(instructed.warnings[0]).toMatch(/unavailable/i);
    expect(instructed.aiFallback).toBe(true);

    const explicitLocal = await service.refinePart(
      adventure,
      { kind: "scene", id: adventure.scenes[1]!.id },
      { useAI: false },
    );
    expect(explicitLocal.aiFallback).toBe(false);
  });

  it("rethrows AbortError without falling back locally when cancelled before or during the AI call", async () => {
    const adventure = makeAdventure();
    const complete = vi.fn();
    const preAborted = new AbortController();
    preAborted.abort();

    await expect(
      refineOneShotPart(
        adventure,
        { kind: "scene", id: adventure.scenes[1]!.id },
        { useAI: true, signal: preAborted.signal },
        {
          gateway: { complete },
          getAIPolicy: () => ({ isEnabled: true, isAvailable: true }),
          getActiveVaultId: () => "vault-1",
        },
      ),
    ).rejects.toThrow();
    expect(complete).not.toHaveBeenCalled();

    const midController = new AbortController();
    complete.mockImplementationOnce(async () => {
      midController.abort();
      throw new DOMException("Cancelled", "AbortError");
    });

    await expect(
      refineOneShotPart(
        adventure,
        { kind: "scene", id: adventure.scenes[1]!.id },
        { useAI: true, signal: midController.signal },
        {
          gateway: { complete },
          getAIPolicy: () => ({ isEnabled: true, isAvailable: true }),
          getActiveVaultId: () => "vault-1",
        },
      ),
    ).rejects.toThrow();
  });

  it("refuses refinement when the active vault changes before or during the AI call", async () => {
    const adventure = makeAdventure();
    let activeVaultId: string | null = "vault-b";
    const complete = vi.fn(async () => {
      activeVaultId = "vault-b";
      return "{}";
    });

    await expect(
      refineOneShotPart(
        adventure,
        { kind: "scene", id: adventure.scenes[1]!.id },
        { useAI: true, requestVaultId: "vault-a" },
        {
          gateway: { complete },
          getAIPolicy: () => ({ isEnabled: true, isAvailable: true }),
          getActiveVaultId: () => activeVaultId,
        },
      ),
    ).rejects.toThrow(/World changed/i);
    expect(complete).not.toHaveBeenCalled();

    activeVaultId = "vault-a";
    await expect(
      refineOneShotPart(
        adventure,
        { kind: "scene", id: adventure.scenes[1]!.id },
        { useAI: true, requestVaultId: "vault-a" },
        {
          gateway: { complete },
          getAIPolicy: () => ({ isEnabled: true, isAvailable: true }),
          getActiveVaultId: () => activeVaultId,
        },
      ),
    ).rejects.toThrow(/World changed/i);
    expect(complete).toHaveBeenCalledOnce();
  });

  it("exports a default oneShotRefineService singleton that handles local refinement and abort", async () => {
    const adventure = makeAdventure();
    const localResult = await oneShotRefineService.refinePart(
      adventure,
      { kind: "scene", id: adventure.scenes[1]!.id },
      { useAI: false },
    );
    expect(localResult.aiFallback).toBe(false);
    expect(localResult.adventure.scenes[1]!.id).toBe(adventure.scenes[1]!.id);

    const aborted = new AbortController();
    aborted.abort();
    await expect(
      oneShotRefineService.refinePart(
        adventure,
        { kind: "scene", id: adventure.scenes[1]!.id },
        { useAI: true, signal: aborted.signal },
      ),
    ).rejects.toThrow();
  });

  it("blocks gateway calls in the default policy gate when discoveryPolicyStore.aiDisabled is true", async () => {
    const adventure = makeAdventure();
    const scene = adventure.scenes[1]!;
    const prevAiDisabled = discoveryPolicyStore.aiDisabled;
    const completeSpy = vi
      .spyOn(inAppAiGeneratorGateway, "complete")
      .mockResolvedValue(
        JSON.stringify({
          situation: "Calm tide.",
          approaches: ["Wait"],
          challenge: {
            type: "exploration",
            description: "Cross the lock.",
            failForward: "Get wet.",
          },
          outcomes: ["Crossed."],
        }),
      );

    try {
      discoveryPolicyStore.aiDisabled = true;
      const blocked = await oneShotRefineService.refinePart(
        adventure,
        { kind: "scene", id: scene.id },
        { useAI: true, instruction: "Use secret" },
      );
      expect(completeSpy).not.toHaveBeenCalled();
      expect(blocked.aiFallback).toBe(true);
      expect(blocked.adventure).toBe(adventure);
      expect(blocked.warnings[0]).toMatch(/unavailable/i);

      discoveryPolicyStore.aiDisabled = false;
      const allowed = await oneShotRefineService.refinePart(
        adventure,
        { kind: "scene", id: scene.id },
        { useAI: true },
      );
      expect(completeSpy).toHaveBeenCalledOnce();
      expect(allowed.aiFallback).toBe(false);
    } finally {
      discoveryPolicyStore.aiDisabled = prevAiDisabled;
      completeSpy.mockRestore();
    }
  });

  it("rejects with vault-switch error instead of falling back when gateway fails after a mid-flight vault switch", async () => {
    const adventure = makeAdventure();
    let activeVaultId: string | null = "vault-a";
    const complete = vi.fn(async () => {
      activeVaultId = "vault-b";
      throw new Error("gateway offline");
    });

    await expect(
      refineOneShotPart(
        adventure,
        { kind: "scene", id: adventure.scenes[1]!.id },
        { useAI: true, requestVaultId: "vault-a" },
        {
          gateway: { complete },
          getAIPolicy: () => ({ isEnabled: true, isAvailable: true }),
          getActiveVaultId: () => activeVaultId,
        },
      ),
    ).rejects.toThrow(/World changed/i);
    expect(complete).toHaveBeenCalledOnce();
  });
});
