export type PostImportActionKind =
  | "open-connections"
  | "create-entity"
  | "generate-related"
  | "view-graph"
  | "open-table"
  | "start-adventure";

export interface PostImportAction {
  id: string;
  label: string;
  description: string;
  icon: string;
  kind: PostImportActionKind;
}

export interface PostImportActionInput {
  sourceGeneratorType: string | null | undefined;
  entityType: string;
  importedCount: number;
  aiDisabled: boolean;
}

const NPC_GENERATOR_TYPES = new Set([
  "npc",
  "dnd-npc",
  "bbeg-generator",
  "character",
  "villain",
  "companion",
  "tavern-npc",
]);

function normalizeGeneratorType(
  sourceGeneratorType: string | null | undefined,
): string {
  return (sourceGeneratorType ?? "").trim().toLowerCase();
}

function buildNpcActions(aiDisabled: boolean): PostImportAction[] {
  const actions: PostImportAction[] = [
    {
      id: "npc-connect",
      label: "Connect to a faction or place",
      description: "Link this character to existing entries",
      icon: "icon-[lucide--link]",
      kind: "open-connections",
    },
    {
      id: "npc-create-linked",
      label: "Create a linked faction or place",
      description: "Add a new entry to build their world",
      icon: "icon-[lucide--plus]",
      kind: "create-entity",
    },
  ];

  if (!aiDisabled) {
    actions.push({
      id: "npc-start-adventure",
      label: "Start an adventure",
      description: "Open solo adventure setup and pick this character",
      icon: "icon-[lucide--compass]",
      kind: "start-adventure",
    });
  } else {
    actions.push({
      id: "npc-view-graph",
      label: "View on the graph",
      description: "See how they fit into your world",
      icon: "icon-[lucide--git-branch]",
      kind: "view-graph",
    });
  }

  return actions;
}

function buildPointCrawlActions(importedCount: number): PostImportAction[] {
  return [
    {
      id: "point-crawl-graph",
      label: "Explore linked locations",
      description:
        importedCount > 1
          ? `See all ${importedCount} imported entries on the graph`
          : "See this point crawl on the graph",
      icon: "icon-[lucide--git-branch]",
      kind: "view-graph",
    },
    {
      id: "point-crawl-add-location",
      label: "Add a connected location",
      description: "Expand the crawl with another node",
      icon: "icon-[lucide--map-pin-plus]",
      kind: "create-entity",
    },
    {
      id: "point-crawl-table",
      label: "Open in Table",
      description: "Review and filter all entries side by side",
      icon: "icon-[lucide--table-2]",
      kind: "open-table",
    },
  ];
}

function buildStarSystemActions(): PostImportAction[] {
  return [
    {
      id: "star-system-add-body",
      label: "Add a planet or station",
      description: "Create a new location inside this system",
      icon: "icon-[lucide--orbit]",
      kind: "create-entity",
    },
    {
      id: "star-system-connect-faction",
      label: "Connect a faction",
      description: "Link powers or rivals to this system",
      icon: "icon-[lucide--link]",
      kind: "open-connections",
    },
    {
      id: "star-system-graph",
      label: "Explore system on graph",
      description: "View the system and its links visually",
      icon: "icon-[lucide--git-branch]",
      kind: "view-graph",
    },
  ];
}

function buildMagicSystemActions(importedCount: number): PostImportAction[] {
  return [
    {
      id: "magic-system-graph",
      label: "Explore linked entities",
      description:
        importedCount > 1
          ? `View the ${importedCount} linked tradition, faction and resource records on the graph`
          : "See how this magic tradition connects to your world",
      icon: "icon-[lucide--git-branch]",
      kind: "view-graph",
    },
    {
      id: "magic-system-connect",
      label: "Link to a settlement or NPC",
      description: "Attach rulers, shrines or practitioners in your vault",
      icon: "icon-[lucide--link]",
      kind: "open-connections",
    },
    {
      id: "magic-system-create-practitioner",
      label: "Create a practitioner NPC",
      description: "Add someone who lives under these magical rules",
      icon: "icon-[lucide--plus]",
      kind: "create-entity",
    },
  ];
}

function buildFallbackActions(aiDisabled: boolean): PostImportAction[] {
  const actions: PostImportAction[] = [
    {
      id: "fallback-connect",
      label: "Add a connection",
      description: "Link this entry to others in your vault",
      icon: "icon-[lucide--link]",
      kind: "open-connections",
    },
    {
      id: "fallback-graph",
      label: "View on the graph",
      description: "Explore where this entry sits in your world",
      icon: "icon-[lucide--git-branch]",
      kind: "view-graph",
    },
  ];

  if (!aiDisabled) {
    actions.push({
      id: "fallback-generate-related",
      label: "Generate related",
      description: "Create a connected entry with AI",
      icon: "icon-[lucide--sparkles]",
      kind: "generate-related",
    });
  } else {
    actions.push({
      id: "fallback-create",
      label: "Create another entry",
      description: "Add a new character, place, or faction",
      icon: "icon-[lucide--plus]",
      kind: "create-entity",
    });
  }

  return actions;
}

/**
 * Maps a freshly imported generator result to 2-3 truthful, working in-app
 * next actions. Pure and deterministic; degrades gracefully when AI is disabled
 * or the generator type is unrecognised.
 */
export function getPostImportActions(
  input: PostImportActionInput,
): PostImportAction[] {
  const normalized = normalizeGeneratorType(input.sourceGeneratorType);

  if (normalized === "point-crawl") {
    return buildPointCrawlActions(input.importedCount);
  }

  if (normalized === "magic-system") {
    return buildMagicSystemActions(input.importedCount);
  }

  if (normalized === "star-system") {
    return buildStarSystemActions();
  }

  if (
    NPC_GENERATOR_TYPES.has(normalized) ||
    (!normalized && input.entityType === "character")
  ) {
    return buildNpcActions(input.aiDisabled);
  }

  return buildFallbackActions(input.aiDisabled);
}
