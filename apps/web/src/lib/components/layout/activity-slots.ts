import { resolve } from "$app/paths";
import { vault } from "#lib/stores/vault.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { isLiveSessionGuest } from "./live-session";
import { isViewActive, matchesPath, navItems, type NavItem } from "./nav-items";

/** The four activities of the phone's bottom bar (#5458). */
export type SlotId = "world" | "prepare" | "play" | "utilities";

export type PhoneSlot = {
  id: SlotId;
  label: string;
  icon: string;
  testId: string;
  current: boolean;
} & (
  | { kind: "link"; href: string }
  | { kind: "panel"; expanded: boolean; open: () => void }
);

type Url = { pathname: string; search?: string };

/** Reads stores, so call it inside a `$derived` to keep the bar reactive. */
export function phoneSlots(url: Url): PhoneSlot[] {
  const items = navItems();
  const item = (id: string) => items.find((i) => i.id === id) as NavItem;
  const active = (id: string) => isViewActive(item(id), url);
  const guest = sessionModeStore.isGuestMode || vault.isGuest;
  const live = isLiveSessionGuest();

  const world: PhoneSlot = {
    id: "world",
    label: "World",
    icon: "icon-[lucide--globe]",
    testId: "phone-bar-world",
    kind: "link",
    href: item("graph").href!,
    current: items.some((i) => i.activity === "world" && isViewActive(i, url)),
  };
  const prepare: PhoneSlot = {
    id: "prepare",
    label: "Prepare",
    icon: "icon-[lucide--pencil-ruler]",
    testId: "phone-bar-prepare",
    kind: "panel",
    open: () => modalUIStore.openPrepare(),
    expanded: modalUIStore.showPrepare,
    current: modalUIStore.showPrepare || active("random"),
  };
  const play: PhoneSlot = {
    id: "play",
    label: "Play",
    icon: item("adventure").icon,
    testId: "phone-bar-play",
    kind: "link",
    href: item("adventure").href!,
    current:
      active("adventure") || matchesPath(resolve("/(app)/dice"), url.pathname),
  };
  const utilities: PhoneSlot = {
    id: "utilities",
    label: "Utilities",
    icon: "icon-[lucide--circle-ellipsis]",
    // The id Cif's tips and focus return already look for (#5459).
    testId: "activity-bar-utilities",
    kind: "panel",
    open: () => modalUIStore.openUtilities(),
    expanded: modalUIStore.showUtilities,
    current: modalUIStore.showUtilities,
  };

  // A live player is never offered a way off the session view.
  if (live) return [world, utilities];
  if (guest) return [world, play, utilities];
  return [world, prepare, play, utilities];
}
