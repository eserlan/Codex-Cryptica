import {
  ADVENTURE_NODE_PLAY_STATES,
  cycleAdventurePlayState,
  normalizeAdventurePlayState,
  type AdventureNodePlayState,
} from "generator-engine/adventure";

export interface AdventurePlayStateUi {
  state: AdventureNodePlayState;
  label: string;
  icon: string;
  /** Pill / badge colours (border, background, text). */
  pillClass: string;
  /** Subtle left-edge accent for the card; empty for `undiscovered`. */
  tintClass: string;
}

const PLAY_STATE_UI: Record<AdventureNodePlayState, AdventurePlayStateUi> = {
  undiscovered: {
    state: "undiscovered",
    label: "Undiscovered",
    icon: "icon-[lucide--circle-dashed]",
    pillClass: "border-theme-border/60 bg-theme-surface/60 text-theme-muted",
    tintClass: "",
  },
  active: {
    state: "active",
    label: "Active",
    icon: "icon-[lucide--compass]",
    pillClass: "border-theme-primary/60 bg-theme-primary/15 text-theme-primary",
    tintClass: "border-l-4 border-l-theme-primary/70",
  },
  resolved: {
    state: "resolved",
    label: "Resolved",
    icon: "icon-[lucide--check-circle-2]",
    pillClass:
      "border-theme-secondary/70 bg-theme-secondary/15 text-theme-text",
    tintClass: "border-l-4 border-l-theme-secondary/70",
  },
  burned: {
    state: "burned",
    label: "Burned",
    icon: "icon-[lucide--flame]",
    // Label uses the text colour: danger-on-light fails contrast in some themes.
    pillClass: "border-theme-danger/70 bg-theme-danger/15 text-theme-text",
    tintClass: "border-l-4 border-l-theme-danger/70",
  },
};

export const PLAY_STATE_OPTIONS: readonly AdventurePlayStateUi[] =
  ADVENTURE_NODE_PLAY_STATES.map((state) => PLAY_STATE_UI[state]);

/** Presentation for any (possibly untrusted) stored play-state value. */
export function getPlayStateUi(value: unknown): AdventurePlayStateUi {
  return PLAY_STATE_UI[normalizeAdventurePlayState(value)];
}

/** Accessible label for the card's one-click cycle button. */
export function describePlayStateCycle(value: unknown): string {
  const current = getPlayStateUi(value);
  const next = PLAY_STATE_UI[cycleAdventurePlayState(value)];
  return `Play state: ${current.label}. Click to mark as ${next.label}.`;
}
