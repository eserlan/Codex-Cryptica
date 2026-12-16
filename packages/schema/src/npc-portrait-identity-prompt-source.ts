import {
  PORTRAIT_ANCESTRY_TOKENS,
  type PortraitProposalLike,
} from "./npc-portrait-identity-types";
import { type ProposalIdentityContextData } from "./proposal-identity-context";
import {
  BEARD_TERMS_RE,
  CLEAN_SHAVEN_RE,
  ANCESTRY_CONFLICTS,
  COMPLEXION_CONFLICTS,
  HAIR_TEXTURE_CONFLICTS,
} from "./npc-portrait-identity-patterns";
import {
  escapeRegex,
  stripWeaponBeards,
  isExplicitFacet,
} from "./npc-portrait-identity-helpers";
import {
  checkExplicitHairColour,
  checkExplicitSinglePattern,
} from "./npc-portrait-identity-appearance";

const ANCESTRY_MENTION_PATTERNS: Record<string, RegExp> = {
  "half-elf": /\bhalf[- ]?elf\b|\bhalf[- ]?elven\b/i,
  "half-orc": /\bhalf[- ]?orc\b|\bhalf[- ]?orcish\b/i,
  elf: /\b(?:elf|elven|elvish)\b/i,
  dwarf: /\b(?:dwarf|dwarven|dwarvish)\b/i,
  orc: /\b(?:orc|orcish)\b/i,
};

function hasAncestryMention(prompt: string, ancestry: string): boolean {
  if (ancestry === "human") return true;
  const pattern =
    ANCESTRY_MENTION_PATTERNS[ancestry] ??
    new RegExp(`\\b${escapeRegex(ancestry)}\\b`, "i");
  return pattern.test(prompt);
}

const WORD_EQUIVALENTS: Record<string, RegExp> = {
  armour: /\barmour|\barmor/i,
  armor: /\barmour|\barmor/i,
  armoured: /\barmour|\barmor/i,
  armored: /\barmour|\barmor/i,
  colour: /\bcolour|\bcolor/i,
  color: /\bcolour|\bcolor/i,
  grey: /\bgrey|\bgray/i,
  gray: /\bgrey|\bgray/i,
};

const STEM_SUFFIXES: readonly (readonly [number, string])[] = [
  [6, "ing"],
  [5, "ed"],
  [5, "e"],
];

function wordMatchesPrompt(word: string, prompt: string): boolean {
  const lower = word.toLowerCase();
  const equivalent = WORD_EQUIVALENTS[lower];
  if (equivalent) return equivalent.test(prompt);

  let stem = lower;
  for (const [minLen, suffix] of STEM_SUFFIXES) {
    if (stem.length >= minLen && stem.endsWith(suffix)) {
      stem = stem.slice(0, -suffix.length);
      break;
    }
  }
  return new RegExp(`\\b${escapeRegex(stem)}`, "i").test(prompt);
}

function hasRequiredCueInPrompt(cue: string, prompt: string): boolean {
  const parts = cue
    .trim()
    .toLowerCase()
    .split("-")
    .filter((part) => part.length >= 3);
  if (parts.length === 0) return true;
  return parts.every((part) => wordMatchesPrompt(part, prompt));
}

function checkPromptAncestryAndPrimary(
  prompt: string,
  proposal: PortraitProposalLike,
  ancestry: string | null,
  issues: string[],
  enforceAncestryConflicts = true,
): void {
  if (ancestry) {
    if (
      enforceAncestryConflicts &&
      ANCESTRY_CONFLICTS[ancestry]?.test(prompt)
    ) {
      issues.push(`Prompt traits contradict ancestry "${ancestry}"`);
    }
    if (!hasAncestryMention(prompt, ancestry)) {
      issues.push(`Prompt omits required ancestry "${ancestry}"`);
    }
  }
  for (const primary of proposal.requiredPrimary) {
    const normalized = primary.trim().toLowerCase();
    if (!normalized || PORTRAIT_ANCESTRY_TOKENS.has(normalized)) continue;
    if (!hasRequiredCueInPrompt(normalized, prompt)) {
      issues.push(`Prompt omits required role or cue "${primary}"`);
    }
  }
}

function checkPromptNationalityAndHeritage(
  prompt: string,
  facets: ProposalIdentityContextData["facets"],
  issues: string[],
): void {
  const { nationality, culturalHeritage } = facets;
  const requiredNationalities = isExplicitFacet(nationality)
    ? nationality.values
    : [];
  const nationalitySet = new Set(
    requiredNationalities.map((v) => v.toLowerCase()),
  );
  const requiredHeritages = isExplicitFacet(culturalHeritage)
    ? culturalHeritage.values.filter(
        (v) => !nationalitySet.has(v.toLowerCase()),
      )
    : [];
  for (const label of [...requiredNationalities, ...requiredHeritages]) {
    const phrase = label.replaceAll("-", " ");
    if (!new RegExp(`\\b${escapeRegex(phrase)}\\b`, "i").test(prompt)) {
      issues.push(`Prompt omits requested identity context "${phrase}"`);
    }
  }
}

function checkPromptRequestedContext(
  prompt: string,
  identityContext: ProposalIdentityContextData | undefined,
  issues: string[],
): void {
  if (!identityContext) return;
  const { facets } = identityContext;
  checkPromptNationalityAndHeritage(prompt, facets, issues);

  checkExplicitSinglePattern(
    prompt,
    isExplicitFacet(facets.complexion) ? facets.complexion.value : null,
    COMPLEXION_CONFLICTS,
    "Prompt overrides explicit requested complexion",
    issues,
  );
  const explicitTexture = isExplicitFacet(facets.hairTexture)
    ? facets.hairTexture.value
    : null;
  checkExplicitSinglePattern(
    prompt,
    explicitTexture,
    HAIR_TEXTURE_CONFLICTS,
    "Prompt overrides explicit requested hairTexture",
    issues,
  );
  if (
    isExplicitFacet(facets.hairColour) &&
    facets.hairColour.values.length > 0
  ) {
    checkExplicitHairColour(
      prompt,
      facets.hairColour.values,
      explicitTexture === "bald" || explicitTexture === "cropped",
      issues,
      "Prompt",
    );
  }
}

export function checkPromptSourceRequirements(
  prompt: string,
  proposal: PortraitProposalLike,
  ancestry: string | null,
  identityContext: ProposalIdentityContextData | undefined,
  tokens: ReadonlySet<string>,
  issues: string[],
  enforceAncestryConflicts = true,
): void {
  checkPromptAncestryAndPrimary(
    prompt,
    proposal,
    ancestry,
    issues,
    enforceAncestryConflicts,
  );
  checkPromptRequestedContext(prompt, identityContext, issues);
  if (tokens.has("bearded") && CLEAN_SHAVEN_RE.test(prompt)) {
    issues.push('Prompt is clean-shaven despite explicit "bearded" cue');
  }
  if (
    tokens.has("clean-shaven") &&
    BEARD_TERMS_RE.test(stripWeaponBeards(prompt))
  ) {
    issues.push(
      'Prompt includes facial hair despite explicit "clean-shaven" cue',
    );
  }
}
