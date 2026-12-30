import {
  classifySoloAdventureError,
  type SoloAiPolicyPort,
  type SoloAiSettingsPort,
  type SoloRecoveryKind,
  type SoloRecoveryState,
  type SoloRecoveryTarget,
} from "#lib/components/solo/solo-adventure-eligibility.js";
import { oracle } from "#lib/stores/oracle.svelte.js";
import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";

export interface AdventureRecoveryPorts {
  policy: SoloAiPolicyPort;
  settings: Pick<
    SoloAiSettingsPort,
    "apiKey" | "effectiveApiKey" | "connectionMode" | "setKey" | "clearKey"
  >;
  isOnline?: () => boolean;
}

export interface AdventureRecoveryManager {
  session?: {
    vaultId?: string;
    id?: string;
    turns?: readonly unknown[];
    pendingRoll?: AdventureManager["session"] extends infer S
      ? S extends { pendingRoll: infer R }
        ? R
        : unknown
      : unknown;
    oocExchanges?: AdventureManager["oocExchanges"];
  } | null;
  phase: AdventureManager["phase"];
  draft?: string;
  oocDraft?: string;
  composerMode?: "play" | "ooc";
  readOnly?: boolean;
  errorMessage: string | null;
  oocErrorMessage?: string | null;
  oocExchanges?: AdventureManager["oocExchanges"];
  setComposerMode?: (mode: "play" | "ooc") => void;
  close?: () => Promise<void>;
  open?: (vaultId: string, sessionId: string) => Promise<void>;
  retryOpening?: () => Promise<void>;
  resolveRoll?: () => Promise<void>;
  submitAction?: (text: string) => Promise<void>;
  submitOocQuestion?: (question: string) => Promise<void>;
  retryOocQuestion?: (exchangeId: string) => Promise<void>;
}

const KEY_RECOVERY_KINDS = new Set<SoloRecoveryKind>([
  "credentials",
  "rate-limit",
  "quota",
]);

/** Lazily reads app-level AI policy and settings stores at call time. */
export function defaultAdventureRecoveryPorts(): AdventureRecoveryPorts {
  return {
    policy: discoveryPolicyStore,
    settings: {
      get apiKey() {
        return oracle.apiKey ?? null;
      },
      get effectiveApiKey() {
        return oracle.effectiveApiKey;
      },
      get connectionMode() {
        return oracle.connectionMode;
      },
      setKey: (key: string) => oracle.setKey(key),
      clearKey: () => oracle.clearKey(),
    },
    isOnline: () =>
      typeof navigator === "undefined" ? true : navigator.onLine !== false,
  };
}

function recoverablePhaseFor(
  session: AdventureRecoveryManager["session"],
): AdventureManager["phase"] {
  if (!session) return "idle";
  const pendingRoll = session.pendingRoll as
    | { suppliedOutcome?: unknown }
    | null
    | undefined;
  if (pendingRoll?.suppliedOutcome) return "ready-to-resolve";
  if (pendingRoll) return "awaiting-roll";
  return "ready";
}

function clearRecoveryError(
  manager: AdventureRecoveryManager,
  target: SoloRecoveryTarget,
): void {
  if (target === "ooc") {
    manager.oocErrorMessage = null;
    return;
  }
  manager.errorMessage = null;
  if (manager.phase === "error" || manager.phase === "offline") {
    manager.phase = recoverablePhaseFor(manager.session);
  }
}

async function retryLatestFailedOoc(
  manager: AdventureRecoveryManager,
): Promise<void> {
  const exchanges = manager.oocExchanges ?? manager.session?.oocExchanges ?? [];
  const latestFailed = [...exchanges]
    .reverse()
    .find((exchange) => exchange.status === "failed");
  if (latestFailed) {
    await manager.retryOocQuestion?.(latestFailed.id);
  }
}

async function retryOocRecovery(
  manager: AdventureRecoveryManager,
): Promise<void> {
  const draft = manager.oocDraft ?? "";
  if (draft.trim()) {
    await manager.submitOocQuestion?.(draft);
    return;
  }
  await retryLatestFailedOoc(manager);
}

async function retryRecoveryTarget(
  manager: AdventureRecoveryManager,
  target: SoloRecoveryTarget,
): Promise<void> {
  if (target === "opening") {
    await manager.retryOpening?.();
    return;
  }
  if (target === "roll") {
    await manager.resolveRoll?.();
    return;
  }
  if (target === "ooc") {
    await retryOocRecovery(manager);
    return;
  }
  const draft = manager.draft ?? "";
  if (draft.trim()) {
    await manager.submitAction?.(draft);
  }
}

function resolveOpeningFlag(manager: AdventureRecoveryManager): boolean {
  const session = manager.session;
  return Boolean(
    session && (session.turns?.length ?? 0) === 0 && !session.pendingRoll,
  );
}

function hasRecoveryTrigger(
  manager: AdventureRecoveryManager,
  scope: "play" | "ooc",
): boolean {
  if (manager.phase === "package-unavailable") return false;
  if (scope === "ooc") return Boolean(manager.oocErrorMessage);
  return Boolean(manager.errorMessage) || manager.phase === "offline";
}

function resolveRecoveryTarget(
  manager: AdventureRecoveryManager,
  scope: "play" | "ooc",
  isOpening: boolean,
): SoloRecoveryTarget {
  if (scope === "ooc") return "ooc";
  if (isOpening) return "opening";
  if (
    manager.phase === "ready-to-resolve" ||
    manager.phase === "awaiting-roll"
  ) {
    return "roll";
  }
  return "play";
}

function readNavigatorOnline(ports: AdventureRecoveryPorts): boolean {
  if (ports.isOnline) return ports.isOnline();
  return typeof navigator === "undefined" ? true : navigator.onLine !== false;
}

function readHasPersonalKey(
  settings: AdventureRecoveryPorts["settings"],
): boolean {
  return Boolean(settings.effectiveApiKey?.trim() || settings.apiKey?.trim());
}

function applyRecoveryConstraints(
  state: SoloRecoveryState,
  readOnly: boolean,
  isOpening: boolean,
): SoloRecoveryState {
  if (readOnly) {
    return {
      ...state,
      canEnableAi: false,
      canConfigureKey: false,
      canUseSharedAi: false,
      canRetry: false,
      canReload: false,
    };
  }
  // Avoid duplicate retry buttons while the dedicated "Retry opening" button is shown.
  if (isOpening) {
    return {
      ...state,
      canRetry: false,
    };
  }
  return state;
}

/** Derives typed inline recovery state for Play or Ask GM errors on `/adventure`. */
export function deriveAdventureRecovery(
  manager: AdventureRecoveryManager,
  scope: "play" | "ooc",
  ports?: AdventureRecoveryPorts,
): SoloRecoveryState | null {
  if (!hasRecoveryTrigger(manager, scope)) return null;

  const resolvedPorts = ports ?? defaultAdventureRecoveryPorts();
  const isPlay = scope === "play";
  const isOpening = isPlay && resolveOpeningFlag(manager);
  const navigatorOnline = readNavigatorOnline(resolvedPorts);
  const rawMessage = isPlay
    ? (manager.errorMessage ?? (manager.phase === "offline" ? "offline" : null))
    : (manager.oocErrorMessage ?? null);

  const state = classifySoloAdventureError({
    error: null,
    rawMessage,
    aiDisabled: resolvedPorts.policy.aiDisabled,
    online: isPlay
      ? navigatorOnline && manager.phase !== "offline"
      : navigatorOnline,
    hasPersonalKey: readHasPersonalKey(resolvedPorts.settings),
    target: resolveRecoveryTarget(manager, scope, isOpening),
  });

  return applyRecoveryConstraints(state, Boolean(manager.readOnly), isOpening);
}

/** Reloads the current session from OPFS while preserving unsent drafts and composer mode. */
export async function reloadAdventurePreservingDraft(
  manager: AdventureRecoveryManager,
): Promise<boolean> {
  const vaultId = manager.session?.vaultId;
  const sessionId = manager.session?.id;
  if (!vaultId || !sessionId) return false;

  const snapshot = {
    draft: manager.draft ?? "",
    oocDraft: manager.oocDraft ?? "",
    composerMode: manager.composerMode ?? ("play" as const),
  };

  await manager.close?.().catch(() => {});
  try {
    await manager.open?.(vaultId, sessionId);
    manager.errorMessage = null;
    manager.oocErrorMessage = null;
    return Boolean(manager.session);
  } finally {
    manager.draft = snapshot.draft;
    manager.oocDraft = snapshot.oocDraft;
    if (manager.setComposerMode) {
      manager.setComposerMode(snapshot.composerMode);
    } else {
      manager.composerMode = snapshot.composerMode;
    }
  }
}

/** Builds `AdventureInlineRecovery` action handlers bound to an `AdventureManager`. */
export function buildAdventureRecoveryHandlers(
  manager: AdventureRecoveryManager,
  ports: AdventureRecoveryPorts,
  target: SoloRecoveryTarget,
  kind?: SoloRecoveryKind,
) {
  const shouldClearKeyError = !kind || KEY_RECOVERY_KINDS.has(kind);
  return {
    onEnableAi: () => {
      ports.policy.toggleAiDisabled(false);
      clearRecoveryError(manager, target);
    },
    onSaveApiKey: async (rawKey: string): Promise<boolean> => {
      const trimmed = rawKey.trim();
      if (!trimmed) return false;
      await ports.settings.setKey(trimmed);
      if (shouldClearKeyError) clearRecoveryError(manager, target);
      return true;
    },
    onUseSharedAi: async () => {
      await ports.settings.clearKey();
      if (shouldClearKeyError) clearRecoveryError(manager, target);
    },
    onRetry: () => retryRecoveryTarget(manager, target),
    onReload: async () => {
      await reloadAdventurePreservingDraft(manager);
    },
    onDismiss: () => {
      clearRecoveryError(manager, target);
    },
  };
}
