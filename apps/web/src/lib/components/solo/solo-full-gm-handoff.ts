import type { AdventureManager } from "#lib/stores/oracle/adventure-manager.svelte.js";
import {
  parseSoloSessionIdentity,
  type SoloSessionIdentity,
} from "./solo-adventure-eligibility.js";
import { SoloAdventureSaveStore } from "./solo-adventure-saves.js";

export interface FullAiGmTarget {
  identity: SoloSessionIdentity;
  fromSolo: boolean;
  skipAutoResumeRoll: boolean;
}

export type SoloSwitchMode = "wait" | "cancel";

export type SoloSwitchResult =
  | { ok: true; url: string }
  | { ok: false; cancelled?: boolean; error?: string };

function requireValidIdentity(
  identity: SoloSessionIdentity,
): SoloSessionIdentity {
  const params = new URLSearchParams({
    vault: identity.vaultId,
    session: identity.sessionId,
  });
  const validated = parseSoloSessionIdentity(params);
  if (!validated) {
    throw new Error("Invalid adventure identity.");
  }
  return validated;
}

function normalizeBase(base: string): string {
  return base.replace(/\/+$/, "");
}

/** Builds a validated full AI GM URL containing only vault/session IDs. */
export function buildFullAiGmUrl(
  base: string,
  identity: SoloSessionIdentity,
  options?: { skipAutoResumeRoll?: boolean },
): string {
  const safe = requireValidIdentity(identity);
  const resumeSuffix = options?.skipAutoResumeRoll ? "&resumeRoll=0" : "";
  return `${normalizeBase(base)}/adventure?vault=${encodeURIComponent(safe.vaultId)}&session=${encodeURIComponent(safe.sessionId)}&from=solo${resumeSuffix}`;
}

/** Builds a validated return URL pointing straight back to the solo reader. */
export function buildReturnToSoloUrl(
  base: string,
  identity: SoloSessionIdentity,
): string {
  const safe = requireValidIdentity(identity);
  return `${normalizeBase(base)}/play/solo?vault=${encodeURIComponent(safe.vaultId)}&session=${encodeURIComponent(safe.sessionId)}`;
}

/** Parses an explicit full AI GM deep link targeting a specific session. */
export function parseFullAiGmTarget(
  params: Pick<URLSearchParams, "get">,
): FullAiGmTarget | null {
  const identity = parseSoloSessionIdentity(params);
  if (!identity) return null;
  return {
    identity,
    fromSolo: params.get("from") === "solo",
    skipAutoResumeRoll: params.get("resumeRoll") === "0",
  };
}

/** Returns true when `vaultId` belongs to the solo adventure save library. */
export function isSoloSessionInLibrary(
  vaultId: string,
  store: Pick<
    SoloAdventureSaveStore,
    "readIndex"
  > = new SoloAdventureSaveStore(),
): boolean {
  if (!vaultId) return false;
  const index = store.readIndex();
  return (
    index.vaultIds.includes(vaultId) || index.lastPlayed?.vaultId === vaultId
  );
}

/** Returns true while an adventure manager has an in-flight turn, OOC, or roll write. */
export function isAdventureManagerBusy(
  manager: Pick<
    AdventureManager,
    "phase" | "oocGenerating" | "rollMutationPending"
  >,
): boolean {
  return (
    manager.phase === "generating" ||
    Boolean(manager.oocGenerating) ||
    Boolean(manager.rollMutationPending)
  );
}

export async function runConfirmedFullGmSwitch(input: {
  switchFn: (
    navigate: (url: string) => void | Promise<void>,
    options: {
      base?: string;
      mode?: SoloSwitchMode;
      onWaitingChange?: (waiting: boolean) => void;
      onNavigateStart?: () => void;
    },
  ) => Promise<SoloSwitchResult>;
  base: string;
  mode: SoloSwitchMode;
  onNavigate?: (url: string) => void | Promise<void>;
  onWaitingChange?: (waiting: boolean) => void;
  onNavigateStart?: () => void;
}): Promise<SoloSwitchResult> {
  const navigate =
    input.onNavigate ?? ((url: string) => window.location.assign(url));
  return input.switchFn(navigate, {
    base: input.base,
    mode: input.mode,
    onWaitingChange: input.onWaitingChange,
    onNavigateStart: input.onNavigateStart,
  });
}

/**
 * Releases the active full AI GM control lease and navigates back to the exact
 * same solo session. Attempts to reopen the session if closing or navigating fails.
 */
export async function executeReturnToSolo(input: {
  manager: AdventureManager;
  base: string;
  navigate: (url: string) => void | Promise<void>;
}): Promise<SoloSwitchResult> {
  const { manager, base, navigate } = input;
  const session = manager.session;
  if (!session) {
    return { ok: false, error: "No active adventure to return to." };
  }
  if (isAdventureManagerBusy(manager)) {
    return {
      ok: false,
      error:
        "Wait for the current turn to finish before returning to solo play.",
    };
  }

  let url: string;
  try {
    url = buildReturnToSoloUrl(base, {
      vaultId: session.vaultId,
      sessionId: session.id,
    });
  } catch {
    return {
      ok: false,
      error: "Unable to return to solo play right now. Your progress is saved.",
    };
  }

  const draftSnapshot = {
    draft: manager.draft,
    oocDraft: manager.oocDraft,
    composerMode: manager.composerMode,
  };
  try {
    await manager.close();
    await navigate(url);
    return { ok: true, url };
  } catch {
    await manager.open(session.vaultId, session.id).catch(() => {});
    manager.draft = draftSnapshot.draft;
    manager.oocDraft = draftSnapshot.oocDraft;
    manager.composerMode = draftSnapshot.composerMode;
    return {
      ok: false,
      error: "Unable to return to solo play right now. Your progress is saved.",
    };
  }
}
