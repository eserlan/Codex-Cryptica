export type SoloAdventureActionId =
  | "continue"
  | "start-new"
  | "choose-adventure"
  | "surprise-me";

export type SoloAdventureShellStatus =
  | "ready"
  | "loading"
  | "error"
  | "playing";

export interface SoloAdventureAction {
  id: SoloAdventureActionId;
  label: string;
  description: string;
  icon: string;
  primary: boolean;
  meta?: string;
  onSelect: () => void;
}

export interface SoloAdventureCapabilities {
  continueAdventure?: {
    available: boolean;
    title?: string;
    location?: string;
    onSelect: () => void;
  };
  startNew?: {
    available: boolean;
    onSelect: () => void;
  };
  chooseAdventure?: {
    available: boolean;
    onSelect: () => void;
  };
  surpriseMe?: {
    available: boolean;
    onSelect: () => void;
  };
}

/**
 * Builds the visible solo library menu in canonical order.
 * Unavailable actions are omitted rather than rendered disabled.
 */
export function deriveSoloLibraryActions(
  capabilities: SoloAdventureCapabilities,
): SoloAdventureAction[] {
  const actions: SoloAdventureAction[] = [];
  const hasContinue = Boolean(capabilities.continueAdventure?.available);

  if (capabilities.continueAdventure?.available) {
    const title = capabilities.continueAdventure.title?.trim();
    const location = capabilities.continueAdventure.location?.trim();
    actions.push({
      id: "continue",
      label: "Continue",
      description: title
        ? `Pick up “${title}” where you left off.`
        : "Resume your adventure in progress.",
      icon: "icon-[lucide--play]",
      primary: true,
      ...(location ? { meta: location } : {}),
      onSelect: capabilities.continueAdventure.onSelect,
    });
  }

  if (capabilities.startNew?.available) {
    actions.push({
      id: "start-new",
      label: "Start a new adventure",
      description: "Begin with a character and premise.",
      icon: "icon-[lucide--feather]",
      primary: !hasContinue,
      onSelect: capabilities.startNew.onSelect,
    });
  }

  if (capabilities.chooseAdventure?.available) {
    actions.push({
      id: "choose-adventure",
      label: "Choose an adventure",
      description: "Pick a prepared or saved story to play.",
      icon: "icon-[lucide--book-open]",
      primary: false,
      onSelect: capabilities.chooseAdventure.onSelect,
    });
  }

  if (capabilities.surpriseMe?.available) {
    actions.push({
      id: "surprise-me",
      label: "Surprise me",
      description: "Jump straight into an opening scene.",
      icon: "icon-[lucide--sparkles]",
      primary: false,
      onSelect: capabilities.surpriseMe.onSelect,
    });
  }

  return actions;
}

/** Resolves the safe return link for guest sessions blocked from solo adventures. */
export function resolveSoloGuestReturnHref(
  base: string,
  publishId: string | null | undefined,
): string {
  const cleanBase = base.replace(/\/+$/, "");
  const trimmedId = publishId?.trim();
  if (trimmedId) {
    return `${cleanBase}/guest/${encodeURIComponent(trimmedId)}`;
  }
  return `${cleanBase}/play`;
}
