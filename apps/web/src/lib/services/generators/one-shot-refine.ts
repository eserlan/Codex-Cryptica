/**
 * One-Shot Adventure Builder (#6791) — in-app single-scene / NPC refinement.
 *
 * Reuses the pure engine's `buildOneShotRegenPrompt`, `applyOneShotRegenResponse`,
 * and `regenerateOneShotLocal` over `inAppAiGeneratorGateway` with
 * `disableVaultTools: true`, `ONE_SHOT_STAGE_GENERATION_CONFIG` (`maxOutputTokens:
 * 16384`), `AbortSignal`, truthful `aiFallback`, and active-vault isolation.
 * Never reads or mutates public SEO session history stores.
 */

import {
  applyOneShotRegenResponse,
  buildOneShotRegenPrompt,
  regenerateOneShotLocal,
  type OneShotRegenTarget,
} from "generator-engine/public-one-shot";
import { ONE_SHOT_STAGE_GENERATION_CONFIG } from "generator-engine/campaign-one-shot-generation";
import type {
  AIGeneratorGateway,
  AIPolicy,
} from "generator-engine/campaign-generator-types";
import type { OneShotAdventure } from "generator-engine/one-shot-types";
import { inAppAiGeneratorGateway } from "#lib/components/generators/campaign-generator-service.js";
import { oracle } from "#lib/stores/oracle.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { assertNotAborted } from "./vault-save-helpers";

export interface OneShotRefineOptions {
  useAI?: boolean;
  instruction?: string;
  signal?: AbortSignal;
  requestVaultId?: string | null;
}

export interface OneShotRefineResult {
  adventure: OneShotAdventure;
  warnings: string[];
  aiFallback: boolean;
}

export interface OneShotRefineDeps {
  gateway: Pick<AIGeneratorGateway, "complete">;
  getAIPolicy: () => AIPolicy;
  getActiveVaultId: () => string | null;
}

const defaultDeps: OneShotRefineDeps = {
  gateway: inAppAiGeneratorGateway,
  getAIPolicy: () => ({
    isEnabled: oracle.isEnabled && !discoveryPolicyStore.aiDisabled,
    isAvailable: !vault.isGuest,
  }),
  getActiveVaultId: () => vault.activeVaultId,
};

function isAbortError(err: unknown, signal?: AbortSignal): boolean {
  if (signal?.aborted) return true;
  return (
    typeof err === "object" &&
    err !== null &&
    (err as { name?: unknown }).name === "AbortError"
  );
}

function assertSameVault(
  expectedVaultId: string | null,
  getActiveVaultId: () => string | null,
): void {
  if ((getActiveVaultId() ?? null) !== expectedVaultId) {
    throw new Error("World changed during one-shot refinement. Please retry.");
  }
}

function fallbackRefine(
  adventure: OneShotAdventure,
  target: OneShotRegenTarget,
  instruction: string | undefined,
  aiFallback: boolean,
  unavailableReason: "disabled" | "failed",
): OneShotRefineResult {
  if (instruction?.trim()) {
    const message =
      unavailableReason === "disabled"
        ? "AI is unavailable, so your change wasn't applied. Nothing was changed."
        : "Couldn't reach the AI, so your change wasn't applied. Nothing was changed.";
    return { adventure, warnings: [message], aiFallback };
  }
  return {
    ...regenerateOneShotLocal(adventure, target),
    aiFallback,
  };
}

export class OneShotRefineService {
  constructor(private readonly deps: OneShotRefineDeps = defaultDeps) {}

  private resolveExpectedVaultId(options: OneShotRefineOptions): string | null {
    return options.requestVaultId !== undefined
      ? (options.requestVaultId ?? null)
      : (this.deps.getActiveVaultId() ?? null);
  }

  private async runGatewayRefine(
    adventure: OneShotAdventure,
    target: OneShotRegenTarget,
    options: OneShotRefineOptions,
    expectedVaultId: string | null,
  ): Promise<OneShotRefineResult> {
    const { systemInstruction, userMessage } = buildOneShotRegenPrompt(
      adventure,
      target,
      options.instruction,
    );
    const raw = await this.deps.gateway.complete(
      userMessage,
      systemInstruction,
      {
        generationConfig: { ...ONE_SHOT_STAGE_GENERATION_CONFIG },
        disableVaultTools: true,
        interaction: undefined,
        signal: options.signal,
      },
    );
    assertNotAborted(options.signal);
    assertSameVault(expectedVaultId, this.deps.getActiveVaultId);
    const text = typeof raw === "string" ? raw : raw.text;
    return {
      ...applyOneShotRegenResponse(adventure, target, text),
      aiFallback: false,
    };
  }

  async refinePart(
    adventure: OneShotAdventure,
    target: OneShotRegenTarget,
    options: OneShotRefineOptions = {},
  ): Promise<OneShotRefineResult> {
    assertNotAborted(options.signal);
    const expectedVaultId = this.resolveExpectedVaultId(options);
    assertSameVault(expectedVaultId, this.deps.getActiveVaultId);

    const policy = this.deps.getAIPolicy();
    const wantAI = options.useAI ?? (policy.isEnabled && policy.isAvailable);
    if (!wantAI || !policy.isEnabled || !policy.isAvailable) {
      return fallbackRefine(
        adventure,
        target,
        options.instruction,
        Boolean(wantAI),
        "disabled",
      );
    }

    try {
      return await this.runGatewayRefine(
        adventure,
        target,
        options,
        expectedVaultId,
      );
    } catch (err) {
      if (isAbortError(err, options.signal) || isVaultSwitchError(err)) {
        throw err;
      }
      assertSameVault(expectedVaultId, this.deps.getActiveVaultId);
      return fallbackRefine(
        adventure,
        target,
        options.instruction,
        true,
        "failed",
      );
    }
  }
}

function isVaultSwitchError(err: unknown): boolean {
  return (
    err instanceof Error &&
    err.message.includes("World changed during one-shot refinement")
  );
}

export const oneShotRefineService = new OneShotRefineService();

export function refineOneShotPart(
  adventure: OneShotAdventure,
  target: OneShotRegenTarget,
  options: OneShotRefineOptions = {},
  deps?: OneShotRefineDeps,
): Promise<OneShotRefineResult> {
  const service = deps ? new OneShotRefineService(deps) : oneShotRefineService;
  return service.refinePart(adventure, target, options);
}

export function canUseOneShotAI(useAI: boolean, storeOnline: boolean): boolean {
  const navigatorOnline =
    typeof navigator === "undefined" ? true : navigator.onLine;
  return useAI && storeOnline && navigatorOnline;
}

/** Manages abort lifecycle and stale-response guarding for UI part refinement. */
export class OneShotRefineRunner {
  private token = 0;
  private controller: AbortController | null = null;

  cancel(): void {
    this.controller?.abort();
    this.controller = null;
    this.token += 1;
  }

  dispose(): void {
    this.cancel();
  }

  async run(
    service: Pick<OneShotRefineService, "refinePart">,
    adventure: OneShotAdventure,
    target: OneShotRegenTarget,
    options: Omit<OneShotRefineOptions, "signal">,
    isSameAdventure: () => boolean,
  ): Promise<
    | { status: "applied"; result: OneShotRefineResult }
    | { status: "stale" }
    | { status: "error"; message: string }
  > {
    const token = ++this.token;
    const controller = new AbortController();
    this.controller = controller;
    try {
      const result = await service.refinePart(adventure, target, {
        ...options,
        signal: controller.signal,
      });
      if (token !== this.token || !isSameAdventure())
        return { status: "stale" };
      return { status: "applied", result };
    } catch (err) {
      if (controller.signal.aborted || token !== this.token) {
        return { status: "stale" };
      }
      const message =
        err instanceof Error && err.message
          ? err.message
          : "That didn't work. Nothing was changed.";
      return { status: "error", message };
    } finally {
      if (token === this.token) {
        this.controller = null;
      }
    }
  }
}
