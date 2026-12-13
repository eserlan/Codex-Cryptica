import { z } from "zod";
import { formatAiCritiqueMarkdown, type MagicSystemAiCritique } from "./ai";
import type { MagicDiagnostics } from "./diagnostics";
import {
  MAGIC_DIMENSIONS,
  MAGIC_DIMENSION_IDS,
  MAGIC_INTENT_METADATA,
  MAGIC_STATUS_LABELS,
  MagicEvaluationSchema,
  getMagicDimension,
  stripUntrustedMedia,
  type MagicDimensionId,
  type MagicEvaluation,
} from "./model";

export interface MagicEvaluationImportDraft {
  type: "note";
  kind: string;
  title: string;
  content: string;
  lore?: string;
  labels: string[];
  status: "draft";
  references?: string[];
  relationships?: {
    title: string;
    type?: string;
    label?: string;
  }[];
  parentReference?: string;
  discoverySource: string;
  sourceGeneratorType: string;
  metadata?: Record<string, unknown>;
}

export const MagicEvaluationExportSchema = z.object({
  format: z.literal("codex-cryptica.magic-system-evaluation/v1"),
  exportedAt: z.string().min(1),
  evaluation: MagicEvaluationSchema,
  diagnostics: z.object({
    intent: z.enum(["hard", "soft", "hybrid"]),
    statusCounts: z.object({
      fit: z.number().int().nonnegative(),
      needsRevision: z.number().int().nonnegative(),
      untested: z.number().int().nonnegative(),
      na: z.number().int().nonnegative(),
      total: z.number().int().positive(),
    }),
    revisionPriorityIds: z.array(z.enum(MAGIC_DIMENSION_IDS)),
  }),
});

export type MagicEvaluationExport = z.infer<typeof MagicEvaluationExportSchema>;

function cleanField(value: string): string {
  return stripUntrustedMedia(value).trim();
}

function resolvedSystemTitle(evaluation: MagicEvaluation): string {
  const normalized = cleanField(evaluation.profile.name)
    .replace(/[\r\n]+/g, " ")
    .replace(/\[\[|\]\]/g, "")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
  return normalized || "Untitled Magic System";
}

export function slugifyMagicSystemFilename(name: string): string {
  const slug = cleanField(name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return slug || "magic-system-evaluation";
}

function renderHintsMarkdown(diagnostics: MagicDiagnostics): string[] {
  if (diagnostics.intentHints.length === 0) return [];
  return [
    "## Intent alignment notes",
    ...diagnostics.intentHints.map(
      (hint) => `- **${hint.title}:** ${hint.detail}`,
    ),
    "",
  ];
}

function renderPrioritiesMarkdown(diagnostics: MagicDiagnostics): string[] {
  const lines = ["## Revision priorities"];
  if (diagnostics.revisionPriorities.length === 0) {
    lines.push(
      "_No dimensions are currently flagged for revision or pinned to the priority queue._",
      "",
    );
    return lines;
  }
  diagnostics.revisionPriorities.forEach((item, index) => {
    const action = cleanField(item.revisionAction);
    const questions = cleanField(item.openQuestions);
    const parts = [
      `${index + 1}. **${item.title}** (${MAGIC_STATUS_LABELS[item.status]})`,
    ];
    if (action) parts.push(`Action: ${action}`);
    if (questions) parts.push(`Open question: ${questions}`);
    lines.push(parts.join(" — "));
  });
  lines.push("");
  return lines;
}

function renderAcceptedQuirksMarkdown(diagnostics: MagicDiagnostics): string[] {
  if (diagnostics.acceptedQuirksAndNa.length === 0) return [];
  return [
    "## Accepted quirks & deliberate N/A choices",
    ...diagnostics.acceptedQuirksAndNa.map(
      (item) =>
        `- **${item.title} (${MAGIC_STATUS_LABELS[item.status]}):** ${cleanField(item.note)}`,
    ),
    "",
  ];
}

function renderOneDimensionMarkdown(
  title: string,
  dim: MagicEvaluation["dimensions"][MagicDimensionId],
): string[] {
  const fields: [string, string][] = [
    ["Evidence", cleanField(dim.evidence)],
    ["Open questions", cleanField(dim.openQuestions)],
    ["Revision action", cleanField(dim.revisionAction)],
    ["Accepted quirk / rationale", cleanField(dim.acceptedQuirk)],
  ];
  const entries = fields
    .filter(([, value]) => value.length > 0)
    .map(([label, value]) => `- **${label}:** ${value}`);
  return [
    "",
    `### ${title} — ${MAGIC_STATUS_LABELS[dim.status]}`,
    ...(entries.length > 0 ? entries : ["- _No notes recorded yet._"]),
  ];
}

export function renderMagicEvaluationMarkdown(
  evaluation: MagicEvaluation,
  diagnostics: MagicDiagnostics,
  aiCritique?: MagicSystemAiCritique | null,
): string {
  const title = resolvedSystemTitle(evaluation);
  const intentMeta = MAGIC_INTENT_METADATA[evaluation.profile.intent];
  const genreTone = cleanField(evaluation.profile.genreTone) || "Not specified";
  const premise =
    cleanField(evaluation.profile.premiseAndRules) ||
    "_No core premise or rules recorded yet._";
  const goal =
    cleanField(evaluation.profile.storyOrTableGoal) ||
    "_No story or table goal recorded yet._";

  const lines: string[] = [
    `# ${title} — Magic System Evaluation`,
    "",
    `- **Design intent:** ${intentMeta.label} (${intentMeta.tagline})`,
    `- **Genre & tone:** ${genreTone}`,
    `- **Dimension breakdown:** ${diagnostics.statusCounts.fit} Fit · ${diagnostics.statusCounts.needsRevision} Needs revision · ${diagnostics.statusCounts.untested} Untested · ${diagnostics.statusCounts.na} N/A`,
    "",
    "## Core premise & rules",
    premise,
    "",
    "## What the magic is meant to do",
    goal,
    "",
    ...renderHintsMarkdown(diagnostics),
    ...renderPrioritiesMarkdown(diagnostics),
    ...renderAcceptedQuirksMarkdown(diagnostics),
    "## Ten-dimension self-assessment",
    ...MAGIC_DIMENSIONS.flatMap((def) =>
      renderOneDimensionMarkdown(def.title, evaluation.dimensions[def.id]),
    ),
  ];

  if (aiCritique) {
    lines.push("", formatAiCritiqueMarkdown(aiCritique));
  }

  return lines.join("\n");
}

export function buildMagicEvaluationExportPayload(
  evaluation: MagicEvaluation,
  diagnostics: MagicDiagnostics,
  exportedAt = new Date().toISOString(),
): MagicEvaluationExport {
  return {
    format: "codex-cryptica.magic-system-evaluation/v1",
    exportedAt,
    evaluation,
    diagnostics: {
      intent: diagnostics.intent,
      statusCounts: diagnostics.statusCounts,
      revisionPriorityIds: diagnostics.revisionPriorities.map(
        (item) => item.dimensionId,
      ),
    },
  };
}

function buildSystemNoteContent(
  evaluation: MagicEvaluation,
  diagnostics: MagicDiagnostics,
  evalLogTitle: string,
): string {
  const intentMeta = MAGIC_INTENT_METADATA[evaluation.profile.intent];
  const genreTone = cleanField(evaluation.profile.genreTone);
  const premise = cleanField(evaluation.profile.premiseAndRules);
  const goal = cleanField(evaluation.profile.storyOrTableGoal);

  const sections: string[] = [
    `**Design intent:** ${intentMeta.label}${genreTone ? ` · **Genre & tone:** ${genreTone}` : ""}`,
    "",
    "## Core premise & rules",
    premise || "_Add the core rules and boundaries of this magic system here._",
    "",
    "## Role at the table or in the story",
    goal ||
      "_Record what this magic is meant to achieve for play or narrative._",
    "",
  ];

  const ruleDimensions: readonly MagicDimensionId[] = [
    "identity",
    "limits",
    "cost",
    "access",
    "world-consequences",
    "clarity",
  ];
  const establishedNotes = ruleDimensions
    .map((id) => {
      const evidence = cleanField(evaluation.dimensions[id].evidence);
      if (!evidence) return null;
      return `- **${getMagicDimension(id).title}:** ${evidence}`;
    })
    .filter((line): line is string => line !== null);

  if (establishedNotes.length > 0) {
    sections.push("## Key working notes", ...establishedNotes, "");
  }

  sections.push(
    "## Evaluation record",
    `Tracked in [[${evalLogTitle}]] (${diagnostics.statusCounts.fit} Fit, ${diagnostics.statusCounts.needsRevision} Needs revision, ${diagnostics.statusCounts.untested} Untested, ${diagnostics.statusCounts.na} N/A).`,
  );

  return sections.join("\n");
}

function buildSystemNoteLore(
  evaluation: MagicEvaluation,
  diagnostics: MagicDiagnostics,
): string {
  const lines: string[] = [];
  const exploitEvidence = cleanField(evaluation.dimensions.exploits.evidence);
  const exploitQuestions = cleanField(
    evaluation.dimensions.exploits.openQuestions,
  );
  if (exploitEvidence || exploitQuestions) {
    lines.push("### Loophole & exploit notes");
    if (exploitEvidence) lines.push(`- **Observed:** ${exploitEvidence}`);
    if (exploitQuestions) lines.push(`- **Open check:** ${exploitQuestions}`);
    lines.push("");
  }

  if (diagnostics.acceptedQuirksAndNa.length > 0) {
    lines.push("### Accepted quirks & deliberate N/A choices");
    for (const item of diagnostics.acceptedQuirksAndNa) {
      lines.push(
        `- **${item.title} (${MAGIC_STATUS_LABELS[item.status]}):** ${cleanField(item.note)}`,
      );
    }
    lines.push("");
  }

  const remainingQuestions = MAGIC_DIMENSIONS.map((def) => {
    const q = cleanField(evaluation.dimensions[def.id].openQuestions);
    return q ? `- **${def.title}:** ${q}` : null;
  }).filter((line): line is string => line !== null);

  if (remainingQuestions.length > 0) {
    lines.push("### Open GM / author questions", ...remainingQuestions);
  }

  return lines.join("\n").trim();
}

/**
 * Builds two linked editable Vault notes (`ImportDraft[]` compatible) for
 * `SeoImportService`: the Magic System note itself, and a child Evaluation &
 * Revision Log note linked via `parentReference` and explicit relationships.
 */
export function buildMagicEvaluationSaveDrafts(
  evaluation: MagicEvaluation,
  diagnostics: MagicDiagnostics,
  aiCritique?: MagicSystemAiCritique | null,
): MagicEvaluationImportDraft[] {
  const systemTitle = resolvedSystemTitle(evaluation);
  const evalLogTitle = `${systemTitle} — Evaluation & Revision Log`;
  const intent = evaluation.profile.intent;

  const systemDraft: MagicEvaluationImportDraft = {
    type: "note",
    kind: "magic-system",
    title: systemTitle,
    content: buildSystemNoteContent(evaluation, diagnostics, evalLogTitle),
    lore: buildSystemNoteLore(evaluation, diagnostics),
    labels: ["magic-system", intent],
    status: "draft",
    references: [evalLogTitle],
    relationships: [
      {
        title: evalLogTitle,
        type: "evaluated_by",
        label: "Evaluation & Revision Log",
      },
    ],
    discoverySource: "magic-system-evaluator",
    sourceGeneratorType: "magic-system-evaluator",
    metadata: {
      evaluatorVersion: 1,
      magicSystemIntent: intent,
    },
  };

  const logMarkdown = renderMagicEvaluationMarkdown(
    evaluation,
    diagnostics,
    aiCritique,
  );
  const evalLogDraft: MagicEvaluationImportDraft = {
    type: "note",
    kind: "magic-system-evaluation",
    title: evalLogTitle,
    content: `${logMarkdown}\n\n---\n\nRelated system: [[${systemTitle}]]`,
    labels: ["magic-system", "evaluation-log"],
    status: "draft",
    parentReference: systemTitle,
    references: [systemTitle],
    relationships: [
      {
        title: systemTitle,
        type: "evaluates",
        label: "Evaluates magic system",
      },
    ],
    discoverySource: "magic-system-evaluator",
    sourceGeneratorType: "magic-system-evaluator",
    metadata: {
      evaluatorVersion: 1,
      magicSystemIntent: intent,
      statusCounts: diagnostics.statusCounts,
    },
  };

  return [systemDraft, evalLogDraft];
}
