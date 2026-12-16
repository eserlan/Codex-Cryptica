import {
  NPC_PORTRAIT_PROMPT_MAX_CHARS,
  NPC_PORTRAIT_PROMPT_MIN_CHARS,
  hasControlChars,
} from "./admin-artwork";
import {
  PORTRAIT_ANCESTRY_TOKENS,
  type PortraitProposalLike,
} from "./npc-portrait-identity-types";
import {
  FILLER_PHRASE_RE,
  PUNCTUATION_ARTEFACT_RE,
  RAW_AXIS_SLUGS_RE,
} from "./npc-portrait-identity-patterns";
import { escapeRegex } from "./npc-portrait-identity-helpers";

function hasRawTokenDump(
  prompt: string,
  proposal: PortraitProposalLike,
): boolean {
  const candidates = [
    ...proposal.optionalCues,
    ...proposal.requiredPrimary.filter((c) => !PORTRAIT_ANCESTRY_TOKENS.has(c)),
  ]
    .map((c) => c.trim().toLowerCase())
    .filter(Boolean);
  const unique = [...new Set(candidates)];
  if (unique.length < 3) return false;
  const tokenPatterns = unique.map((c) =>
    escapeRegex(c).replaceAll("-", "[\\s-]+"),
  );
  const runRe = new RegExp(
    `\\b(?:${tokenPatterns.join("|")})(?:[ \\t]+(?:${tokenPatterns.join("|")})){2,}\\b`,
    "gi",
  );
  for (const match of prompt.matchAll(runRe)) {
    const words = match[0].toLowerCase().trim().split(/\s+/);
    if (new Set(words).size >= 3) return true;
  }
  return false;
}

const PROMPT_FORMAT_RULES: readonly {
  readonly test: (prompt: string) => boolean;
  readonly message: string;
}[] = [
  {
    test: (p) => hasControlChars(p),
    message: "Prompt contains control characters",
  },
  {
    test: (p) => p.length < NPC_PORTRAIT_PROMPT_MIN_CHARS,
    message: `Prompt is too short (minimum ${NPC_PORTRAIT_PROMPT_MIN_CHARS} chars)`,
  },
  {
    test: (p) => p.length > NPC_PORTRAIT_PROMPT_MAX_CHARS,
    message: `Prompt exceeds ${NPC_PORTRAIT_PROMPT_MAX_CHARS} chars`,
  },
  {
    test: (p) =>
      !/\b3:4\b/i.test(p) || /\b16:9\b|\bwide\s+landscape\b/i.test(p),
    message: 'Prompt must specify vertical "3:4" portrait framing',
  },
  {
    test: (p) => !/\bno\s+text\b/i.test(p) || !/\bwatermarks?\b/i.test(p),
    message: 'Prompt must preserve "No text, watermarks" constraints',
  },
  {
    test: (p) => PUNCTUATION_ARTEFACT_RE.test(p),
    message: "Prompt contains malformed punctuation artefacts",
  },
  {
    test: (p) => FILLER_PHRASE_RE.test(p),
    message: "Prompt contains generic filler phrasing",
  },
];

export function checkPromptFormatAndArtefacts(
  prompt: string,
  proposal: PortraitProposalLike,
  issues: string[],
): void {
  for (const rule of PROMPT_FORMAT_RULES) {
    if (rule.test(prompt)) issues.push(rule.message);
  }
  const slugMatch = RAW_AXIS_SLUGS_RE.exec(prompt);
  if (slugMatch) {
    issues.push(
      `Prompt leaks raw internal composition axis slugs (${slugMatch[0]})`,
    );
  }
  if (hasRawTokenDump(prompt, proposal)) {
    issues.push("Prompt echoes an unpunctuated raw cue token dump");
  }
}
