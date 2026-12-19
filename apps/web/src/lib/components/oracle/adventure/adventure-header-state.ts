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
  const desktopLabel =
    phase === "package-unavailable"
      ? "Package unavailable"
      : readOnly
        ? "Read-only in this tab"
        : phase === "offline"
          ? "Waiting for connection"
          : phase;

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

  if (phase === "generating") {
    return {
      phoneLabel: "Generating…",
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

  return {
    phoneLabel: elapsedLabel ? `${phase} · ${elapsedLabel}` : phase,
    desktopLabel,
    tone: "neutral",
    icon: null,
    urgent: false,
    busy: false,
  };
}
