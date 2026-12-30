import type { PendingRoll } from "@codex/adventure-engine";
import type { AdventureState } from "#lib/stores/oracle/adventure-state.svelte.js";

export type AdventureHeaderTone = "danger" | "primary" | "neutral";

export interface AdventureHeaderStatus {
  phoneLabel: string;
  desktopLabel: string;
  tone: AdventureHeaderTone;
  icon: string | null;
  urgent: boolean;
  busy: boolean;
}

export interface AdventureHeaderStatusInput {
  readOnly: boolean;
  phase: AdventureState["phase"];
  pendingRoll: PendingRoll | null | undefined;
  elapsedLabel?: string | null;
}

const PHASE_LABELS: Record<AdventureState["phase"], string> = {
  idle: "Idle",
  starting: "Starting…",
  ready: "Ready",
  generating: "Generating…",
  "awaiting-roll": "Awaiting roll",
  "ready-to-resolve": "Ready to resolve",
  offline: "Waiting for connection",
  error: "Needs attention",
  "package-unavailable": "Package unavailable",
};

function desktopStatusLabel(
  readOnly: boolean,
  phase: AdventureState["phase"],
): string {
  if (phase === "package-unavailable") return PHASE_LABELS[phase];
  if (readOnly) return "Read-only in this tab";
  return PHASE_LABELS[phase];
}

/**
 * Derives compact phone header status metadata and desktop status copy with
 * strict urgency precedence: readOnly > offline > pendingRoll > generating > error > phase.
 */
export function deriveAdventureHeaderStatus({
  readOnly,
  phase,
  pendingRoll,
  elapsedLabel,
}: AdventureHeaderStatusInput): AdventureHeaderStatus {
  const desktopLabel = desktopStatusLabel(readOnly, phase);

  if (phase === "package-unavailable") {
    return {
      phoneLabel: "Package unavailable",
      desktopLabel,
      tone: "danger",
      icon: "icon-[lucide--alert-circle]",
      urgent: true,
      busy: false,
    };
  }

  if (readOnly) {
    return {
      phoneLabel: "Read-only in this tab",
      desktopLabel,
      tone: "danger",
      icon: "icon-[lucide--lock]",
      urgent: true,
      busy: false,
    };
  }

  if (phase === "offline") {
    return {
      phoneLabel: "Waiting for connection",
      desktopLabel,
      tone: "danger",
      icon: "icon-[lucide--wifi-off]",
      urgent: true,
      busy: false,
    };
  }

  if (pendingRoll) {
    return {
      phoneLabel: pendingRoll.suppliedOutcome
        ? "Resolving roll"
        : "Roll needed",
      desktopLabel,
      tone: "primary",
      icon: "icon-[lucide--dices]",
      urgent: true,
      busy: false,
    };
  }

  if (phase === "generating" || phase === "starting") {
    return {
      phoneLabel: phase === "starting" ? "Starting…" : "Generating…",
      desktopLabel,
      tone: "primary",
      icon: "icon-[lucide--loader-2]",
      urgent: false,
      busy: true,
    };
  }

  if (phase === "error") {
    return {
      phoneLabel: "Needs attention",
      desktopLabel,
      tone: "danger",
      icon: "icon-[lucide--alert-circle]",
      urgent: true,
      busy: false,
    };
  }

  const phaseLabel = PHASE_LABELS[phase];
  return {
    phoneLabel: elapsedLabel ? `${phaseLabel} · ${elapsedLabel}` : phaseLabel,
    desktopLabel,
    tone: "neutral",
    icon: null,
    urgent: false,
    busy: false,
  };
}
