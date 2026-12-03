import { basePath } from "#lib/utils/base-path.js";
import { vault } from "#lib/stores/vault.svelte.js";
import { discoveryPolicyStore } from "#lib/stores/ui/discovery-policy.svelte.js";
import { layoutUIStore } from "#lib/stores/ui/layout-ui.svelte.js";
import { modalUIStore } from "#lib/stores/ui/modal-ui.svelte.js";
import { navItems } from "./nav-items";
import type { UtilityRow } from "./utility-items";

/**
 * The Prepare hub (#5458): getting content ready. Whether Generators are on
 * offer is decided by the shared navigation list.
 */
export function prepareRows(): UtilityRow[] {
  const generators = navItems().find((i) => i.id === "generators");
  const aiOff = discoveryPolicyStore.aiDisabled && !vault.isGuest;

  return [
    ...(generators
      ? [
          {
            id: "generators",
            label: generators.label,
            icon: generators.icon,
            kind: "action" as const,
            run: () => modalUIStore.openGeneratorWorkflow(),
          },
        ]
      : []),
    {
      id: "tables",
      label: "Random tables and decks",
      icon: "icon-[lucide--dices]",
      kind: "link",
      href: `${basePath()}/tables`,
      newTab: false,
    },
    {
      id: "templates",
      label: "Templates",
      icon: "icon-[lucide--layout-template]",
      kind: "action",
      run: () => modalUIStore.openSettings("templates"),
    },
    {
      id: "oracle",
      label: aiOff ? "Lore Oracle (AI off, chat unavailable)" : "Lore Oracle",
      icon: "icon-[lucide--sparkles]",
      kind: "action",
      run: () => {
        if (layoutUIStore.activeSidebarTool !== "oracle") {
          layoutUIStore.toggleSidebarTool("oracle");
        }
      },
    },
  ];
}
