import type { FeatureEntry } from "../schema";

export const appNavigation: FeatureEntry = {
  id: "app-navigation",
  title: "Menus: sidebar and top bar",
  summary:
    "Computer side bar: Graph, Map, Canvas, Timeline, Table, Entities, Oracle, Rolls & Decks, Generators, Play, Journal, Shelf, Notes, Chat, Ask Cif. Phone bottom bar: World, Prepare, Play, Utilities. Top bar: Search, Create, Switch Vault, Save, Settings.",
  channel: "production",
  // Not a screen: the bar is on every screen, so it is never matched by area.
  // Only an explicit question retrieves it, like any other feature.
  routes: ["/(app)"],
  areas: ["other"],
  kinds: "any",
  tabs: [],
  workflows: [
    {
      id: "find-a-button",
      title: "Find out what a sidebar button does",
      steps: [
        "Hover over a button in the Activity Bar to see its name. Lines divide world, preparing, playing and utility buttons.",
        "Views take you to another screen: Graph, Map, Canvas, Timeline, Table, Play and Rolls & Decks.",
        "Tools open a panel or window on the current screen: Entities, Oracle, Generators, Shelf, Notes, Session Journal and Chat.",
        "Ask Cif is at the bottom of the bar on a computer; with AI off it says why. On a phone, tap Utilities, then Cif.",
        "A phone bottom bar has four icons: World, Prepare, Play and Utilities. Views are in a row under the top bar.",
      ],
      actionIds: ["app-navigation.open-help"],
    },
    {
      id: "find-a-top-bar-control",
      title: "Find a control in the top bar",
      steps: [
        "Search stays in the top bar at every screen width. Create is there in writable, non-guest vaults; it is absent in shared guest mode.",
        "Switch Vault is your vault's name. Manage vault holds Import data, Export backup and Share campaign.",
        "Save writes to a linked folder. Application Settings is the gear icon.",
        "In Guided Mode, published-world visitors do not see the Die Roller; live-session players keep it.",
        "Guided Mode also hides status icons, Manage vault, Save, Explore public worlds and the computer side bar.",
        "Only guests have a Die Roller button in the top bar. Otherwise roll from Play.",
        "A live-session player leaves with the Leave session icon in the top bar, or near the top right of a full-screen map.",
        "For a live-session player the Codex Cryptica name goes nowhere, and Explore Worlds, Generators and Explore links are not shown.",
      ],
      actionIds: ["app-navigation.open-help"],
    },
    {
      id: "find-a-missing-button",
      title: "Find a button that is not in the bar",
      steps: [
        "On a phone: Generators and tables are in Prepare, the Session Journal on Play, and Shelf, Notes, Chat and Settings in Utilities.",
        "The Toggle menu drawer on a phone holds the Guided Mode switch, vault controls, front page and legal links.",
        "Generators wait until the vault is ready, and Chat is hidden when AI is off.",
        "In a shared world, Generators, Shelf, Notes and Session Journal are not shown.",
      ],
      actionIds: ["app-navigation.open-help"],
    },
  ],
  helpIds: ["finding-your-way-around"],
  related: [
    "graph-view",
    "canvas",
    "vtt-map",
    "chronology",
    "entity-table",
    "solo-session",
    "tables",
    "entity-explorer",
    "lore-oracle",
    "campaign-generator",
    "entity-shelf",
    "session-journal",
    "guided-mode",
    "archive-import",
    "backup-and-restore",
  ],
  actions: [
    {
      id: "app-navigation.open-help",
      action: {
        type: "openHelp",
        helpId: "finding-your-way-around",
        label: "Read: Finding your way around",
      },
    },
  ],
};
