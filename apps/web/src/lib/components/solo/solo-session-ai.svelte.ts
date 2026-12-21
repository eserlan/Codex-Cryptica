import { isAbort } from "#lib/stores/oracle/adventure-generation.svelte.js";
import { type AdventureManagerDependencies } from "#lib/stores/oracle/adventure-manager.svelte.js";
import {
  buildSoloRecoveryState,
  classifySoloAdventureError,
  evaluateSoloAiEligibility,
  resolveSoloAiRequestOptions,
  SoloAiEligibilityError,
  type SoloRecoveryState,
  type SoloRecoveryTarget,
} from "./solo-adventure-eligibility.js";
import { recoverablePhaseFor } from "./solo-session-helpers.js";
import type { SoloAdventureSessionController } from "./solo-session-runtime.svelte.js";

export function isAiBlocked(this: SoloAdventureSessionController): boolean {
  return this.policy.aiDisabled || !this.isStorageAiEnabled();
}

export function isGuestBlocked(this: SoloAdventureSessionController): boolean {
  return this.guestBlocked || this.isGuestMode();
}

export function evaluateEligibility(this: SoloAdventureSessionController) {
  return evaluateSoloAiEligibility({
    isGuest: this.isGuestBlocked(),
    aiDisabled: this.policy.aiDisabled,
    storageAiEnabled: this.isStorageAiEnabled(),
    settingsReady: !this.settingsLoadFailed && this.settingsInitSucceeded,
    online: this.isOnline(),
    connectionMode: this.settings.connectionMode,
    effectiveApiKey: this.settings.effectiveApiKey,
    requireApiKey: this.requireApiKey(),
  });
}

export async function runGuarded<Options extends object, Result>(
  this: SoloAdventureSessionController,
  signal: AbortSignal | undefined,
  options: Options | undefined,
  invoke: (
    mergedOptions: Options & { apiKey?: string; modelName?: string },
  ) => Promise<Result>,
): Promise<Result> {
  if (this.isGuestBlocked()) {
    const err = new SoloAiEligibilityError("guest-mode");
    this.lastProviderError = err;
    throw err;
  }
  if (!this.settingsInitSucceeded) {
    await this.tryInitSettings();
  }
  const kind = this.evaluateEligibility();
  if (kind) {
    const err = new SoloAiEligibilityError(kind);
    this.lastProviderError = err;
    throw err;
  }
  const mergedOptions = {
    ...(options ?? ({} as Options)),
    ...resolveSoloAiRequestOptions(this.settings),
  };
  try {
    return await invoke(mergedOptions);
  } catch (cause) {
    if (!isAbort(cause, signal)) this.lastProviderError = cause;
    throw cause;
  }
}

export function wrapGeneration(
  this: SoloAdventureSessionController,
  service: NonNullable<AdventureManagerDependencies["generation"]>,
): NonNullable<AdventureManagerDependencies["generation"]> {
  return {
    generate: (request, options) =>
      this.runGuarded(options?.signal ?? request.signal, options, (merged) =>
        service.generate(request, merged),
      ),
  };
}

export function wrapOoc(
  this: SoloAdventureSessionController,
  service: NonNullable<AdventureManagerDependencies["ooc"]>,
): NonNullable<AdventureManagerDependencies["ooc"]> {
  return {
    ask: (request, options) =>
      this.runGuarded(options?.signal, options, (merged) =>
        service.ask(request, merged),
      ),
  };
}

export function wrapSummary(
  this: SoloAdventureSessionController,
  service: NonNullable<AdventureManagerDependencies["summary"]>,
): NonNullable<AdventureManagerDependencies["summary"]> {
  return {
    summarize: async (request, options) => {
      if (this.isGuestBlocked()) {
        throw new SoloAiEligibilityError("guest-mode");
      }
      if (!this.settingsInitSucceeded) {
        await this.tryInitSettings();
      }
      const kind = this.evaluateEligibility();
      if (kind) throw new SoloAiEligibilityError(kind);
      const mergedOptions = {
        ...options,
        ...resolveSoloAiRequestOptions(this.settings),
      };
      return service.summarize(request, mergedOptions);
    },
  };
}

export function classifyFailure(
  this: SoloAdventureSessionController,
  target: SoloRecoveryTarget,
  rawMessage: string | null,
): SoloRecoveryState {
  return classifySoloAdventureError({
    error: this.lastSaveError ?? this.lastProviderError,
    rawMessage,
    aiDisabled: this.policy.aiDisabled,
    storageAiEnabled: this.isStorageAiEnabled(),
    online: this.isOnline(),
    hasPersonalKey: this.hasPersonalKey,
    target,
  });
}

export function resetErrorState(this: SoloAdventureSessionController): void {
  this.recovery = null;
  this.lastProviderError = null;
  this.lastSaveError = null;
  this.loadMoreError = null;
  this.confirmExitWithUnsaved = false;
  this.manager.errorMessage = null;
  this.manager.oocErrorMessage = null;
  if (this.manager.phase === "error") {
    this.manager.phase = recoverablePhaseFor(this.manager.session);
  }
}

export function checkActionEligibility(
  this: SoloAdventureSessionController,
  target: SoloRecoveryTarget,
): boolean {
  const kind = this.evaluateEligibility();
  if (!kind) return true;
  this.recovery = buildSoloRecoveryState(kind, {
    target,
    hasPersonalKey: this.hasPersonalKey,
  });
  return false;
}

export async function tryInitSettings(
  this: SoloAdventureSessionController,
): Promise<boolean> {
  if (!this.settings.init) {
    this.settingsInitSucceeded = true;
    this.settingsLoadFailed = false;
    return true;
  }
  try {
    await this.settings.init();
    this.settingsInitSucceeded = true;
    this.settingsLoadFailed = false;
    return true;
  } catch (cause) {
    console.warn("[SoloAdventure] Failed to load AI settings", cause);
    this.settingsInitSucceeded = false;
    this.settingsLoadFailed = true;
    return false;
  }
}

export async function ensureSettingsBeforeAction(
  this: SoloAdventureSessionController,
): Promise<void> {
  if (!this.settingsInitSucceeded && !this.settingsLoadFailed) {
    await this.tryInitSettings();
  }
}

export function enableAi(this: SoloAdventureSessionController): void {
  this.policy.toggleAiDisabled(false);
  if (this.recovery?.kind === "ai-disabled") {
    this.resetErrorState();
  }
}

export async function saveApiKey(
  this: SoloAdventureSessionController,
  rawKey: string,
): Promise<boolean> {
  const trimmed = rawKey.trim();
  if (!trimmed) return false;
  await this.settings.setKey(trimmed);
  if (
    this.recovery &&
    ["credentials", "rate-limit", "quota"].includes(this.recovery.kind)
  ) {
    this.resetErrorState();
  }
  return true;
}

export async function useSharedAi(
  this: SoloAdventureSessionController,
): Promise<void> {
  await this.settings.clearKey();
  if (
    this.recovery &&
    ["credentials", "rate-limit", "quota"].includes(this.recovery.kind)
  ) {
    this.resetErrorState();
  }
}

export function setAiDisclosureAccepted(
  this: SoloAdventureSessionController,
  accepted: boolean,
): void {
  this.aiDisclosureAccepted = accepted;
  if (accepted) this.startError = null;
}
