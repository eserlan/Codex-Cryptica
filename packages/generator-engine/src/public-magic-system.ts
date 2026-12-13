import { NAME_BAN_PROMPT } from "./public-npc";
import { type Rng, defaultRng } from "./random-utils";
import { parseFencedJson } from "./llm-response-utils";
import {
  formatCampaignContextBlock,
  avoidNamesExcludingContext,
} from "./campaign-context";
import { withPublicCreativeCue } from "./public-creative-diversity";
import {
  MAGIC_SYSTEM_DEFAULTS,
  magicSystemConfig,
} from "./public-magic-system-constants";
import {
  extractMagicSystemNames,
  generateMagicSystemLocal,
  resolveMagicSystem,
} from "./public-magic-system-local";
import type { PublicGeneratorOutput } from "./public-generator-types";
import type { SuggestedConnection } from "./campaign-generator-types";
import type {
  MagicSystemDocument,
  MagicSystemGeneratorOptions,
  MagicSystemInstitution,
  MagicSystemResource,
  MagicSystemRigidity,
  ResolvedMagicSystem,
} from "./public-magic-system-types";

export {
  MAGIC_SYSTEM_DEFAULTS,
  magicSystemConfig,
  resolveMagicSystem,
  generateMagicSystemLocal,
  extractMagicSystemNames,
};
export {
  buildMagicSystemSavePlan,
  buildMagicSystemImportDrafts,
  type MagicSystemEntityDraft,
  type MagicSystemSavePlan,
  type MagicSystemImportDraft,
  type BuildMagicSystemSavePlanOptions,
} from "./public-magic-system-save";
export type {
  MagicSystemDocument,
  MagicSystemGeneratorOptions,
  MagicSystemInstitution,
  MagicSystemResource,
  MagicSystemRigidity,
  ResolvedMagicSystem,
} from "./public-magic-system-types";

export interface MagicSystemPrompt {
  systemInstruction: string;
  userMessage: string;
  resolved: ResolvedMagicSystem;
}

function genreFidelityRule(genre: string): string {
  if (/cyberpunk|sci-fi|space opera|lancer|optimistic/i.test(genre)) {
    return `Genre fidelity: stay strictly inside "${genre}". Do not use medieval fantasy terminology (no wizards' guilds, knights, parchment, alchemy, castles, or mana) unless grounded in that setting's own idiom.`;
  }
  if (/modern|superhero|cosmic horror/i.test(genre)) {
    return `Genre fidelity: keep all institutions, tools, laws and vernacular authentic to "${genre}".`;
  }
  return `Genre fidelity: "${genre}" should shape everyday idioms, institutions, countermeasures and material reagents without importing mismatched modern jargon.`;
}

function rigidityContract(resolved: ResolvedMagicSystem): string {
  if (resolved.rigidity === "soft") {
    const costDirective = resolved.hasExplicitCosts
      ? `Honour the author's stated friction ("${resolved.limitsAndCosts}") qualitatively in atmosphere and consequence without turning it into rigid mana-point arithmetic.`
      : "Do NOT invent hard casting fees, mana points, fatigue math or strict spell-slot limits; the user left limits/costs intentionally optional and mysterious. Keep boundaries atmospheric, ambiguous and mythic.";
    return `Design rigidity contract (SOFT magic): keep principles opaque, evocative and responsive to awe, taboo or narrative weight. ${costDirective}`;
  }
  if (resolved.rigidity === "hard") {
    return `Design rigidity contract (HARD magic): establish clear, repeatable laws, explicit capabilities and concrete boundaries ("${resolved.limitsAndCosts}") so clever characters can budget, test, exploit or counter the craft predictably.`;
  }
  return `Design rigidity contract (HYBRID magic): keep routine everyday craft reliable and structured, while leaving deeper reaches uncanny, risky or bound to poorly understood costs ("${resolved.limitsAndCosts}").`;
}

export function buildMagicSystemPrompt(
  options: MagicSystemGeneratorOptions = {},
  sessionContext = "",
  rng: Rng = defaultRng,
): MagicSystemPrompt {
  const { resolved } = resolveMagicSystem(options, rng);
  const contextText = formatCampaignContextBlock(resolved.campaignContext);
  const filteredAvoidNames = avoidNamesExcludingContext(
    resolved.avoidNames,
    [resolved.campaignContext, sessionContext].filter(Boolean).join("\n"),
  );
  const nameBan =
    filteredAvoidNames.length > 0
      ? `\nAlready created in this session — do NOT reuse these names or duplicate concepts:\n- ${filteredAvoidNames.join("\n- ")}\n`
      : "";

  const userMessage = `Design an original, system-neutral RPG magic or supernatural craft system using these specifications:
- Genre / Setting: ${resolved.genre}
- System Design / Rigidity: ${resolved.designApproach}
- Tone: ${resolved.tone}
- Source & Access: ${resolved.source}
- Primary Capabilities: ${resolved.capabilities}
- Limits & Costs: ${resolved.limitsAndCosts}
- Failure Behaviour: ${resolved.failureBehaviour}
- Learning & Progression: ${resolved.learningProgression}
- World Impact Focus: ${resolved.worldImpact}
${contextText}
${genreFidelityRule(resolved.genre)}
${rigidityContract(resolved)}
${nameBan}${NAME_BAN_PROMPT}
${sessionContext}

Avoid cliché fantasy labels ("Ash-Weaving", "Harbour Cords", "Kiln-Glass Sigils", generic fireballs/mana pools) and ensure all parts mutually reinforce each other: source, capabilities, failure mode, progression, institution, catalyst/canon and countermeasures must belong to the same world logic.

Return ONLY a valid JSON object matching this exact schema:
{
  "title": "Distinctive name for the magic tradition",
  "summary": "One concise sentence explaining how it works and why the world feels it",
  "content": "Player-facing Markdown with headings: ## Overview & Sensory Signature, ## Source & Practitioner Access, ## What It Can Do (Capabilities), ${resolved.hasExplicitCosts ? "## Limits, Costs & Hard Prohibitions" : "## Boundaries & Unspoken Restraint"}, ## Failure & Visible Miscasting, ## Learning & Progression, ## World Impact (${resolved.worldImpact}), and ## Countermeasures & Ordinary Defences",
  "lore": "GM-only Markdown with headings: ### At a Glance, ### Author Intent & Adjudication Guide, ### Hidden Truths, Loopholes & Escalation, ### Connected Entities, and ### Adventure Hooks",
  "institution": {
    "title": "Name of one controlling, licensing, teaching or chronicling faction",
    "publicRole": "What everyone sees this institution do",
    "internalTension": "The disagreement splitting its members",
    "secret": "GM-only secret this institution conceals (never repeat in content)",
    "relationshipLabel": "regulated by"
  },
  "resource": {
    "title": "Name of one physical reagent/focus OR central canon/almanac",
    "entityType": "item or note",
    "description": "Physical form or text role",
    "scarcityOrAccess": "How practitioners obtain or safeguard it",
    "gmSecret": "GM-only loophole or supply threat (never repeat in content)",
    "relationshipLabel": "channels"
  },
  "labels": ["magic-system", "${resolved.rigidity}"],
  "connections": []
}

Consistency and secrecy audit before output:
1. Never put "institution.secret" or "resource.gmSecret" or GM loopholes inside "content".
2. Use British English spelling throughout.
3. Return ONLY the raw JSON object without code fences.`;

  return {
    systemInstruction:
      "You are an expert tabletop worldbuilding designer specialising in original, internally consistent magic systems across any genre. Output valid JSON only.",
    userMessage: withPublicCreativeCue(userMessage, "object", rng),
    resolved,
  };
}

function nonEmpty(value: unknown, fallback: string): string {
  return typeof value === "string" && value.trim() ? value.trim() : fallback;
}

function parseConnections(raw: unknown): SuggestedConnection[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const parsed = raw
    .filter(
      (c): c is { targetTitle: string; relationship: string } =>
        Boolean(c) &&
        typeof (c as { targetTitle?: unknown }).targetTitle === "string" &&
        typeof (c as { relationship?: unknown }).relationship === "string",
    )
    .map((c) => ({
      targetTitle: c.targetTitle.trim(),
      relationship: c.relationship.trim(),
    }));
  return parsed.length > 0 ? parsed : [];
}

function leaksSecret(content: string, secret: string): boolean {
  const normSecret = secret.trim().replace(/\s+/g, " ").toLowerCase();
  if (normSecret.length < 30) return false;
  const normContent = content.trim().replace(/\s+/g, " ").toLowerCase();
  return normContent.includes(normSecret);
}

function asRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === "object" && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : {};
}

function buildLocalBaseline(
  resolved?: Partial<ResolvedMagicSystem>,
): PublicGeneratorOutput {
  return generateMagicSystemLocal(resolved ?? {});
}

function parseRawInstitution(
  raw: unknown,
  fallback: MagicSystemInstitution,
): MagicSystemInstitution {
  const inst = asRecord(raw);
  return {
    title: nonEmpty(inst.title, fallback.title),
    publicRole: nonEmpty(inst.publicRole, fallback.publicRole),
    internalTension: nonEmpty(inst.internalTension, fallback.internalTension),
    secret: nonEmpty(inst.secret, fallback.secret),
    relationshipLabel: nonEmpty(
      inst.relationshipLabel,
      fallback.relationshipLabel,
    ),
    labels: fallback.labels,
  };
}

function parseRawResource(
  raw: unknown,
  fallback: MagicSystemResource,
): MagicSystemResource {
  const res = asRecord(raw);
  const entityType =
    res.entityType === "note" || res.entityType === "item"
      ? res.entityType
      : fallback.entityType;
  return {
    title: nonEmpty(res.title, fallback.title),
    entityType,
    description: nonEmpty(res.description, fallback.description),
    scarcityOrAccess: nonEmpty(res.scarcityOrAccess, fallback.scarcityOrAccess),
    gmSecret: nonEmpty(res.gmSecret, fallback.gmSecret),
    relationshipLabel: nonEmpty(
      res.relationshipLabel,
      entityType === "item" ? "channels" : "preserved in",
    ),
    labels: fallback.labels,
  };
}

function collectMagicLabels(
  rawLabels: unknown,
  rigidity: MagicSystemRigidity,
): string[] {
  const extra = Array.isArray(rawLabels)
    ? rawLabels.filter(
        (l): l is string => typeof l === "string" && l.trim().length > 0,
      )
    : [];
  return [...new Set(["magic-system", rigidity, ...extra])];
}

export function tryParseMagicSystemResponse(
  text: string,
  resolved?: Partial<ResolvedMagicSystem>,
): PublicGeneratorOutput | null {
  try {
    const data = parseFencedJson<Record<string, unknown>>(text);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;

    const title = nonEmpty(data.title, "");
    const content = nonEmpty(data.content, "");
    const lore = nonEmpty(data.lore, "");
    if (!title || !content || !lore) return null;

    const fallbackDoc = buildLocalBaseline(resolved).magicSystem!;
    const institution = parseRawInstitution(
      data.institution,
      fallbackDoc.institution,
    );
    const resource = parseRawResource(data.resource, fallbackDoc.resource);
    if (
      leaksSecret(content, institution.secret) ||
      leaksSecret(content, resource.gmSecret)
    ) {
      return null;
    }

    const labels = collectMagicLabels(data.labels, fallbackDoc.rigidity);
    const summary = nonEmpty(data.summary, fallbackDoc.summary);
    const connections = parseConnections(data.connections);
    const magicSystem: MagicSystemDocument = {
      ...fallbackDoc,
      title,
      summary,
      content,
      lore,
      labels,
      institution,
      resource,
      ...(connections ? { connections } : {}),
    };

    return {
      type: "note",
      kind: "magic-system",
      title,
      summary,
      content,
      lore,
      labels,
      status: "active",
      magicSystem,
      ...(connections ? { connections } : {}),
    };
  } catch {
    return null;
  }
}

export function parseMagicSystemResponse(
  text: string,
  resolved?: Partial<ResolvedMagicSystem>,
): PublicGeneratorOutput {
  return (
    tryParseMagicSystemResponse(text, resolved) ?? buildLocalBaseline(resolved)
  );
}
