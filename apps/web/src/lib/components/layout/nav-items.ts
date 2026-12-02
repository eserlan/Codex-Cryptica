import { resolve } from "$app/paths";
import { vault } from "#lib/stores/vault.svelte.js";
import { quickNoteStore } from "#lib/stores/quicknote.svelte.js";
import { sessionJournalStore } from "#lib/stores/session-journal.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { guestVault } from "#lib/stores/guest-vault.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { guestChatStore } from "#lib/stores/guest-chat.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { isVaultReadyForGenerators } from "#lib/stores/vault/readiness.js";

/**
 * The one list of application navigation, shared by the Activity Bar and the
 * mobile menu drawer (#2247).
 *
 * These were two hand-maintained copies and the drawer had already fallen
 * behind — it was missing Timeline entirely and carried a different Graph
 * icon. One source means a feature is added once and appears in both, and the
 * active-state rule is written once rather than re-derived per link.
 */

/** `view` items navigate; `tool` items toggle something in place. */
export type NavGroup = "view" | "tool";

/**
 * Where an item appears on a phone. `overflow` items are left out of the
 * Activity Bar and reached through the menu drawer instead; the desktop rail
 * is vertical and full-height, so it shows everything regardless.
 */
export type NavPlacement = "bar" | "overflow";

/**
 * What the user is doing when they reach for an item (#5455). This is
 * separate from `group`, which says how an item behaves: World is the
 * campaign's views, Prepare is getting content ready, Play is running a
 * session, and Utility is everything around the work. The bar, drawer and
 * rail group by it; the assignment follows the agreed navigation map in
 * `docs/ia/navigation-baseline.md`.
 */
export const NAV_ACTIVITIES = ["world", "prepare", "play", "utility"] as const;
export type NavActivity = (typeof NAV_ACTIVITIES)[number];

export interface NavItem {
  id: string;
  icon: string;
  label: string;
  /** Optional richer hover tooltip; falls back to `label` when unset. */
  title?: string;
  href?: string;
  /**
   * Extra paths that should light this item up. Used where one entry fronts
   * more than one route, rather than spending a second slot in the bar.
   */
  alsoActiveFor?: string[];
  action?: () => void;
  group: NavGroup;
  placement: NavPlacement;
  activity: NavActivity;
}

const JOURNAL_LABELS = {
  start: "Start Session Journal",
  open: "Open Session Journal",
  resume: "Resume Session Journal",
} as const;

const stripSlash = (path: string) => path.replace(/\/+$/, "");

/**
 * Matched per path segment, not by bare prefix: `/tables` starts with
 * `/table`, so a prefix test lit up the Entity Table alongside it.
 */
export function matchesPath(href: string, pathname: string): boolean {
  const targetPath = href.split("?")[0];
  const target = stripSlash(targetPath);
  const current = stripSlash(pathname.split("?")[0]);
  // The app root has no segment of its own to anchor on, so a prefix test
  // would match every route beneath it. Compared against `base` rather than
  // "" so this still holds if the app is ever served from a subpath.
  if (target === stripSlash(resolve("/(app)"))) return current === target;
  return current === target || current.startsWith(`${target}/`);
}

export function isViewActive(
  item: NavItem,
  urlOrPath: string | { pathname: string; search?: string },
): boolean {
  if (!item.href) return false;

  const pathname =
    typeof urlOrPath === "string" ? urlOrPath : urlOrPath.pathname;
  const search = typeof urlOrPath === "string" ? "" : (urlOrPath.search ?? "");
  const [itemPath, itemQuery] = item.href.split("?");

  if (itemQuery) {
    const itemParams = new URLSearchParams(itemQuery);
    const currentParams = new URLSearchParams(search);
    for (const [key, val] of itemParams.entries()) {
      if (currentParams.get(key) !== val) return false;
    }
    return matchesPath(itemPath, pathname);
  }

  return [item.href, ...(item.alsoActiveFor ?? [])].some((href) =>
    matchesPath(href, pathname),
  );
}

export function isToolActive(item: NavItem): boolean {
  if (item.id === "guest-chat") {
    return sessionModeStore.isGuestMode
      ? guestChatStore.showChatModal
      : layoutUIStore.mainViewMode === "guest-chat";
  }
  if (item.id === "generators") {
    return modalUIStore.generatorWorkflow.open;
  }
  if (item.id === "session-journal") {
    return quickNoteStore.isOpen && quickNoteStore.activeTab === "journal";
  }
  return layoutUIStore.activeSidebarTool === item.id;
}

export function splitByGroup(items: NavItem[]) {
  return {
    views: items.filter((i) => i.group === "view"),
    tools: items.filter((i) => i.group === "tool"),
  };
}

/**
 * Reads stores, so call it inside a `$derived` to keep the list reactive.
 */
export function navItems(): NavItem[] {
  const items: NavItem[] = [
    {
      id: "graph",
      icon: "icon-[lucide--network]",
      label: "Graph",
      title: "Knowledge Graph",
      href:
        sessionModeStore.isGuestMode && guestVault.publishId
          ? resolve("/(app)/guest/[publishId]", {
              publishId: guestVault.publishId,
            })
          : resolve("/(app)"),
      group: "view",
      placement: "bar",
      activity: "world",
    },
    {
      id: "map",
      icon: "icon-[lucide--compass]",
      label: "Map",
      title: "World Map",
      href: resolve("/(app)/map"),
      group: "view",
      placement: "bar",
      activity: "world",
    },
    {
      id: "canvas",
      icon: "icon-[lucide--layout]",
      label: "Canvas",
      title: "Spatial Canvas",
      href: resolve("/(app)/canvas"),
      group: "view",
      placement: "bar",
      activity: "world",
    },
    {
      id: "timeline",
      icon: "icon-[lucide--calendar-days]",
      label: "Timeline",
      title: "World Chronology",
      href: resolve("/(app)/timeline"),
      group: "view",
      placement: "bar",
      activity: "world",
    },
    {
      id: "table",
      icon: "icon-[lucide--table]",
      label: "Table",
      title: "Entity Table — overview, filter, and sort all entities",
      href: resolve("/(app)/table"),
      group: "view",
      placement: "bar",
      activity: "world",
    },
    {
      id: "adventure",
      icon: "icon-[lucide--swords]",
      label: "Play",
      title: "Play — start a solo session, or let the Oracle run an adventure",
      href: resolve("/(app)/play"),
      alsoActiveFor: [resolve("/(app)/adventure")],
      group: "view",
      // The desktop rail has room for a first-class Play workspace. On a
      // phone it remains in the navigation drawer, where its label can stay
      // clear without crowding the fixed-size bottom bar.
      placement: "overflow",
      activity: "play",
    },
    {
      // Tables and decks are two modes of one workspace, so they share one
      // slot and switch inside it.
      id: "random",
      icon: "icon-[lucide--dices]",
      // Not "Random": the drawer renders these labels as visible text, where
      // a bare modifier would sit next to "Table" (the entity table) and read
      // as the less table-ish of the two.
      label: "Rolls & Decks",
      title: "Random Tables & Card Decks — roll and draw from your own",
      href: resolve("/(app)/tables"),
      alsoActiveFor: [resolve("/(app)/decks")],
      group: "view",
      placement: "overflow",
      // One slot fronts both pages for now. Authoring tables is Prepare; drawing
      // from decks moves to Play with the dice in #5456.
      activity: "prepare",
    },
    {
      id: "explorer",
      icon: "icon-[lucide--database]",
      label: "Entities",
      title: "Entity Explorer",
      action: () => layoutUIStore.toggleSidebarTool("explorer"),
      group: "tool",
      placement: "bar",
      activity: "world",
    },
    {
      id: "oracle",
      icon: "icon-[lucide--sparkles]",
      label: "Oracle",
      title: vault.isGuest
        ? "Lore Oracle — ask about the world lore you can see. AI is an assistive layer, never required."
        : "Lore Oracle — optional AI assist. Ask for summaries, plot hooks, and connections when you choose. AI is an assistive layer, never required.",
      action: () => layoutUIStore.toggleSidebarTool("oracle"),
      group: "tool",
      placement: "bar",
      activity: "world",
    },
  ];

  if (!sessionModeStore.isGuestMode && isVaultReadyForGenerators(vault)) {
    items.push({
      id: "generators",
      icon: "icon-[lucide--wand-2]",
      label: "Generators",
      title:
        "Generators — create characters, factions, locations, and campaign lore",
      action: () => {
        if (modalUIStore.generatorWorkflow.open) {
          modalUIStore.closeGeneratorWorkflow();
        } else {
          modalUIStore.openGeneratorWorkflow();
        }
      },
      group: "tool",
      placement: "overflow",
      activity: "prepare",
    });
  }

  if (!sessionModeStore.isGuestMode) {
    items.push({
      id: "shelf",
      icon: "icon-[lucide--library]",
      label: "Shelf",
      title:
        "The Shelf — carry entities between your vaults. Held in this browser; not a backup.",
      action: () => layoutUIStore.toggleSidebarTool("shelf"),
      group: "tool",
      placement: "overflow",
      activity: "utility",
    });

    items.push({
      id: "quicknote",
      icon: "icon-[lucide--zap]",
      label: "Notes",
      title: "QuickNote Scratchpad",
      action: () => quickNoteStore.toggle(),
      group: "tool",
      placement: "overflow",
      activity: "utility",
    });

    // Slice 2 of the Session Journal (#3407): reachable from anywhere, not
    // only from the Journal tab inside the scratchpad. Selecting it never
    // starts a journal; that stays an explicit action in the journal view.
    const journalState = sessionJournalStore.controlState;
    items.push({
      id: "session-journal",
      icon: "icon-[lucide--book-open]",
      label: JOURNAL_LABELS[journalState],
      title: `${JOURNAL_LABELS[journalState]} — a running record of your session`,
      action: () => {
        // Read at click time, not from the snapshot the item was built with,
        // so a state change since the last render cannot mark the wrong thing.
        if (sessionJournalStore.controlState === "resume") {
          sessionJournalStore.open();
        }
        quickNoteStore.openJournal();
      },
      group: "tool",
      placement: "overflow",
      activity: "play",
    });
  }

  if (vault.isGuest || !discoveryPolicyStore.aiDisabled) {
    items.push({
      id: "guest-chat",
      icon: "icon-[lucide--messages-square]",
      label: "Chat",
      title: "Guest Chat — speak with enabled characters in-character.",
      action: () => {
        if (sessionModeStore.isGuestMode) {
          guestChatStore.showChatModal = !guestChatStore.showChatModal;
          if (guestChatStore.showChatModal) {
            layoutUIStore.leftSidebarOpen = false;
          }
          return;
        }

        if (layoutUIStore.mainViewMode === "guest-chat") {
          layoutUIStore.mainViewMode = "visualization";
        } else {
          layoutUIStore.mainViewMode = "guest-chat";
          layoutUIStore.leftSidebarOpen = false;
        }
      },
      group: "tool",
      placement: "overflow",
      activity: "utility",
    });
  }

  return items;
}
