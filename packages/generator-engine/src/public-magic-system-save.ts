import type { MagicSystemDocument } from "./public-magic-system-types";

export interface MagicSystemEntityDraft {
  type: "note" | "faction" | "item";
  kind?: string;
  title: string;
  content: string;
  lore: string;
  labels: string[];
  collision?: string;
}

export interface MagicSystemSavePlan {
  system: MagicSystemEntityDraft;
  institution: {
    draft: MagicSystemEntityDraft;
    link: string;
    ticked: boolean;
    collision?: string;
  };
  resource: {
    draft: MagicSystemEntityDraft;
    link: string;
    ticked: boolean;
    collision?: string;
  };
  source?: {
    entityId: string;
    labelOptions: string[];
    label: string;
    ticked: boolean;
  };
}

export interface BuildMagicSystemSavePlanOptions {
  existingTitles: ReadonlyMap<string, string>;
  source?: {
    entityId: string;
    entityType: string;
  };
}

const SOURCE_LABELS = [
  "practised in",
  "documented in",
  "regulated by",
  "related",
];

function lookupCollision(
  title: string,
  existingTitles: ReadonlyMap<string, string>,
): string | undefined {
  return existingTitles.get(title.trim().toLowerCase());
}

function stripMarkdownImages(text: string): string {
  return text
    .replace(/!\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/!\[([^\]]*)\]\[[^\]]*\]/g, "$1")
    .replace(/<img\b[^>]*>/gi, "");
}

function institutionContent(doc: MagicSystemDocument): string {
  return stripMarkdownImages(
    `### Role & Mandate\n${doc.institution.publicRole}\n\n### Connected Magic System\nAssociated with [[${doc.title}]] (${doc.institution.relationshipLabel}).`,
  );
}

function institutionLore(doc: MagicSystemDocument): string {
  return stripMarkdownImages(
    `### Internal Tension\n${doc.institution.internalTension}\n\n### GM-Only Secret\n${doc.institution.secret}`,
  );
}

function resourceContent(doc: MagicSystemDocument): string {
  return stripMarkdownImages(
    `### Description & Role\n${doc.resource.description}\n\n### Scarcity & Access\n${doc.resource.scarcityOrAccess}\n\n### Connected Magic System\nTied directly to [[${doc.title}]] (${doc.resource.relationshipLabel}).`,
  );
}

function resourceLore(doc: MagicSystemDocument): string {
  return stripMarkdownImages(
    `### GM-Only Vulnerability\n${doc.resource.gmSecret}`,
  );
}

export function buildMagicSystemSavePlan(
  doc: MagicSystemDocument,
  options: BuildMagicSystemSavePlanOptions,
): MagicSystemSavePlan {
  const { existingTitles, source } = options;
  const systemContent = stripMarkdownImages(
    [doc.summary ? `*${doc.summary}*` : "", doc.content]
      .filter(Boolean)
      .join("\n\n"),
  );
  const system: MagicSystemEntityDraft = {
    type: "note",
    kind: "magic-system",
    title: doc.title,
    content: systemContent,
    lore: stripMarkdownImages(doc.lore),
    labels: [...new Set(["magic-system", ...doc.labels])],
    collision: lookupCollision(doc.title, existingTitles),
  };

  const instCollision = lookupCollision(doc.institution.title, existingTitles);
  const resCollision = lookupCollision(doc.resource.title, existingTitles);

  const plan: MagicSystemSavePlan = {
    system,
    institution: {
      draft: {
        type: "faction",
        title: doc.institution.title,
        content: institutionContent(doc),
        lore: institutionLore(doc),
        labels: [
          ...new Set(["faction", "magic-system", ...doc.institution.labels]),
        ],
        collision: instCollision,
      },
      link: doc.institution.relationshipLabel || "regulated by",
      ticked: true,
      collision: instCollision,
    },
    resource: {
      draft: {
        type: doc.resource.entityType,
        title: doc.resource.title,
        content: resourceContent(doc),
        lore: resourceLore(doc),
        labels: [...new Set(["magic-system", ...doc.resource.labels])],
        collision: resCollision,
      },
      link: doc.resource.relationshipLabel || "channels",
      ticked: true,
      collision: resCollision,
    },
  };

  if (source) {
    plan.source = {
      entityId: source.entityId,
      labelOptions: SOURCE_LABELS,
      label: SOURCE_LABELS[0],
      ticked: true,
    };
  }

  return plan;
}

export interface MagicSystemImportDraft {
  type: "note" | "faction" | "item";
  kind?: string;
  title: string;
  content: string;
  lore: string;
  labels: string[];
  status: "active";
  relationships?: Array<{
    title: string;
    type: string;
    label: string;
  }>;
}

/**
 * Public SEO save handoff: exports the Magic System Note as the root plus
 * its linked Faction and Resource/Canon entities so SeoImportService imports
 * and connects all three editable entries in the local Codex vault.
 */
export function buildMagicSystemImportDrafts(
  doc: MagicSystemDocument,
): MagicSystemImportDraft[] {
  const plan = buildMagicSystemSavePlan(doc, {
    existingTitles: new Map(),
  });
  return [
    {
      type: "note",
      kind: "magic-system",
      title: plan.system.title,
      content: plan.system.content,
      lore: plan.system.lore,
      labels: plan.system.labels,
      status: "active",
      relationships: [
        {
          title: plan.institution.draft.title,
          type: plan.institution.link,
          label: plan.institution.link,
        },
        {
          title: plan.resource.draft.title,
          type: plan.resource.link,
          label: plan.resource.link,
        },
      ],
    },
    {
      type: "faction",
      title: plan.institution.draft.title,
      content: plan.institution.draft.content,
      lore: plan.institution.draft.lore,
      labels: plan.institution.draft.labels,
      status: "active",
    },
    {
      type: plan.resource.draft.type,
      title: plan.resource.draft.title,
      content: plan.resource.draft.content,
      lore: plan.resource.draft.lore,
      labels: plan.resource.draft.labels,
      status: "active",
    },
  ];
}
