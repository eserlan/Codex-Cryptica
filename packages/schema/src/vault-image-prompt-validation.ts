/**
 * Catalogue-free hygiene & secrecy validator for single-call authored Vault
 * image prompts, plus shared Markdown GM-only section stripping.
 */

import { hasControlChars } from "./admin-artwork";
import type { ShotSize } from "./art-direction-optics";
import type { StatureId } from "./art-direction-stature";
import { collectNameTokens } from "./art-direction-subject";
import {
  FILLER_PHRASE_RE,
  PUNCTUATION_ARTEFACT_RE,
  TIGHT_CROP_OUT_OF_FRAME_RE,
} from "./npc-portrait-identity-patterns";

export interface AuthorImagePromptResponse {
  prompt: string;
  anchors: string[];
  stature?: StatureId;
  resolvedStyle?: string;
}

export interface VaultImagePromptValidationInput {
  response: unknown;
  /** Proper names (entity title, aliases, linked titles) forbidden from prompt/style. */
  forbiddenNames?: readonly (string | undefined)[];
  /**
   * In-memory secret names or phrases from GM-only/lore content.
   * Never persisted or included in validation issue messages sent to LLMs.
   */
  forbiddenTerms?: readonly string[];
  /** Target shotSize for framing/crop contradiction checks. */
  shotSize?: ShotSize;
  /** Whether at least one anchor is required (default true). */
  requireAnchors?: boolean;
  /** Minimum prompt length in chars (default 120). */
  minPromptLength?: number;
  /** Maximum prompt length in chars (default 4000). */
  maxPromptLength?: number;
}

export interface VaultImagePromptValidationResult {
  valid: boolean;
  issues: string[];
  normalized?: AuthorImagePromptResponse;
}

export const OMISSION_META_FILLER_RE =
  /\b(?:no further (?:physical |visual )?(?:features|details|description|appearance) (?:specified|provided|given|available|mentioned)|(?:features|appearance|details) (?:are |were )?not (?:specified|provided|given|mentioned|described)|no (?:physical|visual) (?:features|details|description) (?:specified|provided|given|available)|cannot be determined from|unknown physical (?:appearance|features)|(?:as described|mentioned) in (?:the )?(?:vault|notes|lore|text|context))\b/i;

const VALID_STATURE_IDS = new Set<StatureId>([
  "mundane",
  "renowned",
  "mythic",
  "divine",
]);

const TIGHT_SHOT_SIZES = new Set<ShotSize>([
  "medium-close",
  "close",
  "extreme-close",
  "insert",
]);

const WIDE_OR_FULL_SHOT_SIZES = new Set<ShotSize>([
  "extreme-wide",
  "wide",
  "full",
]);

const TIGHT_CROP_FULL_BODY_RE = /\bfull[- ]?body\b/i;
const WIDE_SHOT_MACRO_RE = /\b(?:macro\s+insert|extreme\s+close[- ]?up)\b/i;

const ANCHOR_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "of",
  "in",
  "on",
  "at",
  "to",
  "and",
  "or",
  "with",
  "from",
  "for",
  "her",
  "his",
  "their",
  "its",
  "over",
  "under",
  "around",
]);

const DEFAULT_MIN_PROMPT_LENGTH = 120;
const DEFAULT_MAX_PROMPT_LENGTH = 4000;
const MAX_RESOLVED_STYLE_LENGTH = 400;

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesWholeToken(text: string, token: string): boolean {
  const trimmed = token.trim();
  if (!trimmed) return false;
  if (/^[\p{L}\p{N}]/u.test(trimmed) && /[\p{L}\p{N}]$/u.test(trimmed)) {
    const pattern = new RegExp(
      `(?<![\\p{L}\\p{N}])${escapeRegExp(trimmed)}(?![\\p{L}\\p{N}])`,
      "iu",
    );
    return pattern.test(text);
  }
  return text.toLowerCase().includes(trimmed.toLowerCase());
}

/**
 * One-word tokens often come from longer titles, where they are ordinary words
 * (`Iron Merchants`, `Coaching House`). They only count as a name when written
 * like one, so `iron-grey hair` passes and `Iron's hammer` does not.
 */
function leaksName(text: string, token: string): boolean {
  if (/\s/.test(token.trim())) return matchesWholeToken(text, token);
  const pattern = new RegExp(
    `(?<![\\p{L}\\p{N}])${escapeRegExp(token)}(?![\\p{L}\\p{N}])`,
    "giu",
  );
  return Array.from(text.matchAll(pattern)).some(([match]) =>
    /^[^\p{Ll}]/u.test(match),
  );
}

function anchorTokens(anchor: string): string[] {
  return anchor
    .toLowerCase()
    .split(/[^a-z0-9\p{L}\p{N}]+/u)
    .map((token) => token.trim())
    .filter((token) => token.length >= 3 && !ANCHOR_STOPWORDS.has(token));
}

function hasPromptTokenOverlap(promptLower: string, token: string): boolean {
  if (promptLower.includes(token)) return true;
  if (token.length >= 5) {
    const stem = token.slice(0, token.length - 1);
    return promptLower.includes(stem);
  }
  return false;
}

function isAnchorCovered(prompt: string, anchor: string): boolean {
  const trimmed = anchor.trim();
  if (!trimmed) return false;
  const promptLower = prompt.toLowerCase();
  if (promptLower.includes(trimmed.toLowerCase())) return true;

  const tokens = anchorTokens(trimmed);
  if (tokens.length === 0) return false;
  const matched = tokens.filter((token) =>
    hasPromptTokenOverlap(promptLower, token),
  ).length;
  const required = tokens.length <= 2 ? 1 : Math.ceil(tokens.length * 0.5);
  return matched >= required;
}

function checkForbiddenSecrets(
  texts: readonly string[],
  forbiddenTerms: readonly string[],
): boolean {
  for (const rawTerm of forbiddenTerms) {
    const term = rawTerm.trim();
    if (term.length < 4) continue;
    for (const text of texts) {
      if (text && leaksName(text, term)) return true;
    }
  }
  return false;
}

function checkPromptText(
  prompt: string,
  input: VaultImagePromptValidationInput,
  issues: string[],
): void {
  const minLength = input.minPromptLength ?? DEFAULT_MIN_PROMPT_LENGTH;
  const maxLength = input.maxPromptLength ?? DEFAULT_MAX_PROMPT_LENGTH;

  if (hasControlChars(prompt)) {
    issues.push("Prompt contains control characters");
  }
  if (prompt.length < minLength) {
    issues.push(`Prompt is too short (minimum ${minLength} chars)`);
  }
  if (prompt.length > maxLength) {
    issues.push(`Prompt exceeds ${maxLength} chars`);
  }
  if (PUNCTUATION_ARTEFACT_RE.test(prompt)) {
    issues.push("Prompt contains malformed punctuation artefacts");
  }
  if (FILLER_PHRASE_RE.test(prompt)) {
    issues.push("Prompt contains generic quality/appearance filler phrasing");
  }
  if (OMISSION_META_FILLER_RE.test(prompt)) {
    issues.push(
      "Prompt contains omission meta-filler instead of visual description",
    );
  }
  if (
    input.shotSize &&
    TIGHT_SHOT_SIZES.has(input.shotSize) &&
    (TIGHT_CROP_OUT_OF_FRAME_RE.test(prompt) ||
      TIGHT_CROP_FULL_BODY_RE.test(prompt))
  ) {
    issues.push(
      `Prompt includes full-body or out-of-frame attire for ${input.shotSize} framing`,
    );
  }
  if (
    input.shotSize &&
    WIDE_OR_FULL_SHOT_SIZES.has(input.shotSize) &&
    WIDE_SHOT_MACRO_RE.test(prompt)
  ) {
    issues.push(
      `Prompt includes macro/extreme close-up framing that contradicts ${input.shotSize} shot size`,
    );
  }
}

function checkAnchorsAndNames(
  prompt: string,
  resolvedStyle: string | undefined,
  anchors: string[],
  input: VaultImagePromptValidationInput,
  issues: string[],
): void {
  if (input.requireAnchors !== false && anchors.length === 0) {
    issues.push("Missing visual anchors array");
  }
  for (const anchor of anchors) {
    if (!isAnchorCovered(prompt, anchor)) {
      issues.push(`Visual anchor "${anchor}" is missing from the prompt`);
    }
  }

  const nameTokens = collectNameTokens([...(input.forbiddenNames || [])]);
  const surfaces = [prompt, resolvedStyle || "", ...anchors];
  for (const token of nameTokens) {
    if (surfaces.some((surface) => leaksName(surface, token))) {
      issues.push(`Prompt leaks proper name (${token})`);
    }
  }

  if (
    input.forbiddenTerms &&
    input.forbiddenTerms.length > 0 &&
    checkForbiddenSecrets(surfaces, input.forbiddenTerms)
  ) {
    issues.push(
      "Prompt includes excluded secret or GM-only lore that must not appear in a player-visible image",
    );
  }
}

function normalizeStature(
  rawStature: unknown,
  issues: string[],
): StatureId | undefined {
  if (rawStature === undefined || rawStature === null || rawStature === "") {
    return undefined;
  }
  if (typeof rawStature !== "string") {
    issues.push(
      "Invalid stature; expected one of mundane, renowned, mythic, divine",
    );
    return undefined;
  }
  const normalized = rawStature.trim().toLowerCase() as StatureId;
  if (!VALID_STATURE_IDS.has(normalized)) {
    issues.push(
      `Invalid stature "${rawStature}"; expected one of mundane, renowned, mythic, divine`,
    );
    return undefined;
  }
  return normalized;
}

function normalizeResolvedStyle(
  rawStyle: unknown,
  issues: string[],
): string | undefined {
  if (rawStyle === undefined || rawStyle === null || rawStyle === "") {
    return undefined;
  }
  if (typeof rawStyle !== "string") {
    issues.push("resolvedStyle must be a string when provided");
    return undefined;
  }
  const trimmed = rawStyle.trim();
  if (!trimmed) return undefined;
  if (hasControlChars(trimmed)) {
    issues.push("resolvedStyle contains control characters");
  }
  if (trimmed.length > MAX_RESOLVED_STYLE_LENGTH) {
    issues.push(`resolvedStyle exceeds ${MAX_RESOLVED_STYLE_LENGTH} chars`);
  }
  if (FILLER_PHRASE_RE.test(trimmed) || PUNCTUATION_ARTEFACT_RE.test(trimmed)) {
    issues.push(
      "resolvedStyle contains filler phrasing or punctuation artefacts",
    );
  }
  return trimmed;
}

function parseAnchorList(rawAnchors: unknown, issues: string[]): string[] {
  if (!Array.isArray(rawAnchors)) {
    issues.push("anchors must be an array of strings");
    return [];
  }
  return rawAnchors
    .filter((item): item is string => typeof item === "string")
    .map((item) => item.trim())
    .filter(Boolean);
}

/**
 * Validates a structured JSON response returned by the single-call Vault image
 * prompt author.
 */
export function validateAuthoredVaultPrompt(
  input: VaultImagePromptValidationInput,
): VaultImagePromptValidationResult {
  const issues: string[] = [];
  const raw = input.response;
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) {
    return {
      valid: false,
      issues: ["Response must be a JSON object with prompt and anchors"],
    };
  }

  const record = raw as Record<string, unknown>;
  const rawPrompt =
    typeof record.prompt === "string" ? record.prompt.trim() : "";
  if (!rawPrompt) {
    issues.push("Prompt must be a non-empty string");
  } else {
    checkPromptText(rawPrompt, input, issues);
  }

  const anchors = parseAnchorList(record.anchors, issues);
  const stature = normalizeStature(record.stature, issues);
  const resolvedStyle = normalizeResolvedStyle(record.resolvedStyle, issues);

  if (rawPrompt) {
    checkAnchorsAndNames(rawPrompt, resolvedStyle, anchors, input, issues);
  }

  if (issues.length > 0) {
    return { valid: false, issues };
  }

  return {
    valid: true,
    issues: [],
    normalized: {
      prompt: rawPrompt,
      anchors,
      ...(stature ? { stature } : {}),
      ...(resolvedStyle ? { resolvedStyle } : {}),
    },
  };
}

const PAIRED_GM_COMMENT_RE =
  /<!--\s*(gm-only|secret)\b[^>]*-->([\s\S]*?)<!--\s*\/\1\s*-->/gi;
const SINGLE_GM_COMMENT_RE = /<!--\s*(?:gm-only|secret)\b([\s\S]*?)-->/gi;
const GM_HEADING_TITLE_RE =
  /\b(?:gm[- ]only(?:\s+truths?)?|gm[- ]notes?|secrets?|deep\s+lore\s*(?:&|and)\s*secrets?|hidden\s+truths?|spoilers?|keeper[- ]notes?|dm[- ]notes?|private[- ]notes?)\b/i;

function isGmHeadingLine(line: string): number | null {
  const match = line.match(/^(#{1,6})\s+(.+?)\s*$/);
  if (!match) return null;
  const headingText = match[2].replace(/[*_`~]/g, "").trim();
  if (!GM_HEADING_TITLE_RE.test(headingText)) return null;
  return match[1].length;
}

function headingLevel(line: string): number | null {
  const match = line.match(/^(#{1,6})\s+/);
  return match ? match[1].length : null;
}

function stripCommentSecretBlocks(
  markdown: string,
  omittedBlocks: string[],
): string {
  const capture = (full: string, body?: string) => {
    const content = (body || full).trim();
    if (content) omittedBlocks.push(content);
    return "";
  };
  return markdown
    .replace(PAIRED_GM_COMMENT_RE, (full, _tag, body) => capture(full, body))
    .replace(SINGLE_GM_COMMENT_RE, (full, body) => capture(full, body));
}

interface SecretScanState {
  inFence: boolean;
  activeSecretLevel: number | null;
  activeSecretLines: string[];
  kept: string[];
  omittedBlocks: string[];
}

function flushSecretLines(state: SecretScanState): void {
  const joined = state.activeSecretLines.join("\n").trim();
  if (joined) state.omittedBlocks.push(joined);
  state.activeSecretLines = [];
}

function processSecretScanLine(line: string, state: SecretScanState): void {
  if (/^\s*(?:```|~~~)/.test(line)) state.inFence = !state.inFence;
  if (state.inFence) {
    (state.activeSecretLevel !== null
      ? state.activeSecretLines
      : state.kept
    ).push(line);
    return;
  }

  const level = headingLevel(line);
  if (state.activeSecretLevel !== null) {
    if (level === null || level > state.activeSecretLevel) {
      state.activeSecretLines.push(line);
      return;
    }
    flushSecretLines(state);
    state.activeSecretLevel = null;
  }

  const secretLevel = isGmHeadingLine(line);
  if (secretLevel !== null) {
    state.activeSecretLevel = secretLevel;
    state.activeSecretLines.push(line);
    return;
  }
  state.kept.push(line);
}

/**
 * Strips GM-only/secret Markdown headings and HTML comment blocks while
 * returning the omitted blocks separately for in-memory secrecy validation.
 */
export function stripGmOnlySectionsWithSecrets(markdown: string): {
  publicMarkdown: string;
  omittedBlocks: string[];
} {
  if (!markdown) return { publicMarkdown: "", omittedBlocks: [] };
  const omittedBlocks: string[] = [];
  const stripped = stripCommentSecretBlocks(markdown, omittedBlocks);
  const state: SecretScanState = {
    inFence: false,
    activeSecretLevel: null,
    activeSecretLines: [],
    kept: [],
    omittedBlocks,
  };

  for (const line of stripped.split(/\r?\n/)) {
    processSecretScanLine(line, state);
  }
  flushSecretLines(state);

  return {
    publicMarkdown: state.kept
      .join("\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim(),
    omittedBlocks: state.omittedBlocks,
  };
}

/**
 * Strips GM-only/secret Markdown headings and comment blocks, leaving only
 * player-safe public Markdown.
 */
export function stripGmOnlySections(markdown: string): string {
  return stripGmOnlySectionsWithSecrets(markdown).publicMarkdown;
}
