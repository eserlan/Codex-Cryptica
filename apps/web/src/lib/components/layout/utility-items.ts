import { basePath } from "#lib/utils/base-path.js";
import { isHelpAssistantEnabled } from "#lib/config/help-assistant.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { sessionModeStore } from "#lib/stores/ui/session-mode.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { onboardingStore } from "#lib/stores/ui/onboarding.svelte.js";
import { openImportWindow } from "#lib/stores/ui/navigation.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { soloPlayGuard } from "#lib/stores/solo-session-instance.js";
import { p2pGuestService } from "#lib/cloud-bridge/p2p/guest-service.js";
import {
  helpAssistant,
  toggleCif,
} from "#lib/stores/help-assistant/help-runtime.js";
import { goToFrontPage } from "./app-header-actions";
import { navItems } from "./nav-items";

/**
 * The Utilities list (#5459): everything around the work, in one place. Shelf,
 * Notes and Chat are taken from the shared navigation list, so who gets them
 * is decided in one place.
 */
export type UtilityRow = { id: string; label: string; icon: string } & (
  | { kind: "action"; run: () => void }
  | { kind: "link"; href: string; newTab: boolean }
  | { kind: "unavailable"; reason: string }
);

export interface UtilityGroup {
  label: string;
  rows: UtilityRow[];
}

const CIF_OFF_REASON = "Off because AI is disabled. Help still works.";

const action = (
  id: string,
  label: string,
  icon: string,
  run: () => void,
): UtilityRow => ({ id, label, icon, kind: "action", run });

const link = (
  id: string,
  label: string,
  icon: string,
  path: string,
  newTab: boolean,
): UtilityRow => ({
  id,
  label,
  icon,
  kind: "link",
  href: `${basePath()}${path}`,
  newTab,
});

function fromNav(id: string): UtilityRow[] {
  return navItems()
    .filter((item) => item.id === id)
    .map((item) =>
      action(item.id, item.label, item.icon, () => item.action?.()),
    );
}

/** No row at all in a build without the assistant: nobody could turn it on. */
function cifRows(): UtilityRow[] {
  if (!isHelpAssistantEnabled()) return [];
  const base = {
    id: "cif",
    label: "Cif",
    icon: "icon-[lucide--message-circle-question]",
  };
  if (discoveryPolicyStore.aiDisabled) {
    return [{ ...base, kind: "unavailable", reason: CIF_OFF_REASON }];
  }
  return [
    action(base.id, base.label, base.icon, () => {
      if (!helpAssistant.isOpen) toggleCif();
    }),
  ];
}

/** Rows that change a vault the user owns, so guests get none of them. */
function vaultRows(): UtilityRow[] {
  if (sessionModeStore.isGuestMode) return [];
  const importRow = action(
    "import",
    "Import data",
    "icon-[lucide--folder-input]",
    openImportWindow,
  );
  if (!vault.isInitialized) return [importRow];
  return [
    action("switch-vault", "Switch vault", "icon-[lucide--database]", () =>
      modalUIStore.openVaultSwitcher(),
    ),
    importRow,
    action("share", "Share campaign", "icon-[lucide--share-2]", () => {
      soloPlayGuard.requestShare();
    }),
  ];
}

/**
 * A live-session player gets no way out of the session from here (owner
 * decision, #5459). A published world has a `publishId`; a live session
 * does not.
 */
function leavingRows(): UtilityRow[] {
  const isLiveSessionGuest =
    sessionModeStore.isGuestMode &&
    ["connecting", "handshaking", "connected", "reconnecting"].includes(
      p2pGuestService.state.status,
    );
  if (isLiveSessionGuest) return [];
  return [
    link(
      "explore",
      "Explore worlds",
      "icon-[lucide--compass]",
      "/worlds",
      false,
    ),
    action(
      "front-page",
      "Front page",
      "icon-[lucide--book-open]",
      goToFrontPage,
    ),
  ];
}

/** Reads stores, so call it inside a `$derived` to keep the list reactive. */
export function utilityGroups(): UtilityGroup[] {
  return [
    {
      label: "Help",
      rows: [
        ...cifRows(),
        action("help", "Help", "icon-[lucide--help-circle]", () =>
          modalUIStore.openSettings("help"),
        ),
        ...fromNav("guest-chat"),
      ],
    },
    { label: "Tools", rows: [...fromNav("quicknote"), ...fromNav("shelf")] },
    { label: "World", rows: vaultRows() },
    {
      label: "App",
      rows: [
        action("settings", "Settings", "icon-[lucide--settings]", () =>
          modalUIStore.openSettings("vault"),
        ),
        ...leavingRows(),
        action("changelog", "Changelog", "icon-[lucide--history]", () => {
          onboardingStore.showChangelog = true;
        }),
        link("privacy", "Privacy", "icon-[lucide--shield]", "/privacy", true),
        link("terms", "Terms", "icon-[lucide--file-text]", "/terms", true),
      ],
    },
  ].filter((group) => group.rows.length > 0);
}
