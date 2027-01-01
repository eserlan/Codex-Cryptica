/**
 * Marketing-safe `localStorage` handoff contract for structured public adventure
 * and one-shot payloads (#6809).
 *
 * Intentionally imports zero modules from `@codex/adventure-engine/materialiser`
 * or vault stores so public generator routes stay off heavy runtime chunks.
 */

import { z } from "zod";
import type { StorageLike } from "#lib/utils/runtime-deps.js";
import { ImportDraftSchema, type ImportDraft } from "./import-draft.js";
import { strictLocalStorage } from "./storage-errors.js";

export const PENDING_ADVENTURE_ENVELOPE_KIND =
  "codex-pending-adventure" as const;
export const MAX_PENDING_ADVENTURE_BYTES = 1024 * 1024;
const PENDING_ADVENTURE_CHOICES_PREFIX = "__codex_pending_adventure_choices:";

const MAX_WALK_DEPTH = 64;
const MAX_WALK_ENTRIES = 100_000;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);
const UTF8_ENCODER = new TextEncoder();

export type PendingAdventureKind =
  | "one-shot"
  | "adventure-scenario"
  | "adventure-json-v1";

const PendingAdventureEnvelopeSchema = z.object({
  kind: z.literal(PENDING_ADVENTURE_ENVELOPE_KIND),
  version: z.literal(1),
  packageId: z.string().trim().min(1),
  sourceGeneratorType: z.string().trim().min(1),
  adventureKind: z.enum([
    "one-shot",
    "adventure-scenario",
    "adventure-json-v1",
  ]),
  data: z.record(z.string(), z.unknown()),
  fallbackDraft: ImportDraftSchema.optional(),
});

export type PendingAdventureEnvelope = z.infer<
  typeof PendingAdventureEnvelopeSchema
>;

const PendingAdventureChoicesSchema = z.object({
  noteTitle: z.string().optional(),
  gmOnly: z.boolean().optional(),
  parentId: z.string().nullable().optional(),
  confirmedReuse: z.record(z.string(), z.string()).optional(),
  targetVaultId: z.string().nullable().optional(),
});

export type PendingAdventureChoices = z.infer<
  typeof PendingAdventureChoicesSchema
>;

export type ParsePendingAdventureEnvelopeResult =
  | { status: "ok"; envelope: PendingAdventureEnvelope }
  | { status: "not_adventure" }
  | { status: "invalid"; message: string };

export class PendingAdventurePayloadTooLargeError extends Error {
  readonly byteLength: number;
  readonly maxBytes: number;

  constructor(byteLength: number, maxBytes = MAX_PENDING_ADVENTURE_BYTES) {
    super(
      `Adventure handoff payload is ${byteLength} bytes, exceeding the ${maxBytes}-byte limit.`,
    );
    this.name = "PendingAdventurePayloadTooLargeError";
    this.byteLength = byteLength;
    this.maxBytes = maxBytes;
  }
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

type WalkEntry = { value: unknown; depth: number };

function enqueueObjectProperties(
  value: object,
  depth: number,
  stack: WalkEntry[],
  entries: { count: number },
): string | null {
  const keys = Object.getOwnPropertyNames(value);
  entries.count += keys.length;
  if (entries.count > MAX_WALK_ENTRIES) {
    return "Staged adventure payload exceeds maximum structural size.";
  }
  for (const key of keys) {
    if (UNSAFE_KEYS.has(key)) {
      return `Disallowed key "${key}" in staged adventure payload.`;
    }
  }
  const record = value as Record<string, unknown>;
  for (let i = keys.length - 1; i >= 0; i -= 1) {
    stack.push({ value: record[keys[i]!], depth: depth + 1 });
  }
  return null;
}

function enqueueArrayItems(
  items: unknown[],
  depth: number,
  stack: WalkEntry[],
  entries: { count: number },
): string | null {
  entries.count += items.length;
  if (entries.count > MAX_WALK_ENTRIES) {
    return "Staged adventure payload exceeds maximum structural size.";
  }
  for (let i = items.length - 1; i >= 0; i -= 1) {
    stack.push({ value: items[i], depth: depth + 1 });
  }
  return null;
}

/**
 * Iteratively checks an unknown value for prototype-pollution keys within
 * bounded depth and entry count limits.
 */
export function findUnsafePendingAdventureKey(root: unknown): string | null {
  const stack: WalkEntry[] = [{ value: root, depth: 0 }];
  const seen = new Set<object>();
  const entries = { count: 0 };

  while (stack.length > 0) {
    const { value, depth } = stack.pop()!;
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    if (depth > MAX_WALK_DEPTH) {
      return "Staged adventure payload exceeds maximum nesting depth.";
    }
    seen.add(value);

    const err = Array.isArray(value)
      ? enqueueArrayItems(value, depth, stack, entries)
      : enqueueObjectProperties(value, depth, stack, entries);
    if (err) return err;
  }

  return null;
}

export function createPendingAdventureEnvelope(input: {
  packageId: string;
  sourceGeneratorType: string;
  adventureKind: PendingAdventureKind;
  data: Record<string, unknown>;
  fallbackDraft?: ImportDraft;
}): PendingAdventureEnvelope {
  const unsafeData = findUnsafePendingAdventureKey(input.data);
  if (unsafeData) throw new Error(unsafeData);
  if (input.fallbackDraft !== undefined) {
    const unsafeFallback = findUnsafePendingAdventureKey(input.fallbackDraft);
    if (unsafeFallback) throw new Error(unsafeFallback);
  }

  const envelope = PendingAdventureEnvelopeSchema.parse({
    kind: PENDING_ADVENTURE_ENVELOPE_KIND,
    version: 1,
    packageId: input.packageId,
    sourceGeneratorType: input.sourceGeneratorType,
    adventureKind: input.adventureKind,
    data: input.data,
    ...(input.fallbackDraft !== undefined
      ? { fallbackDraft: input.fallbackDraft }
      : {}),
  });

  const byteLength = UTF8_ENCODER.encode(JSON.stringify(envelope)).byteLength;
  if (byteLength > MAX_PENDING_ADVENTURE_BYTES) {
    throw new PendingAdventurePayloadTooLargeError(
      byteLength,
      MAX_PENDING_ADVENTURE_BYTES,
    );
  }

  return envelope;
}

function skipJsonWhitespace(raw: string, start: number): number {
  let i = start;
  while (i < raw.length) {
    const c = raw.charCodeAt(i);
    if (c !== 0x20 && c !== 0x09 && c !== 0x0a && c !== 0x0d) break;
    i += 1;
  }
  return i;
}

function scanJsonStringEnd(raw: string, quoteIndex: number): number {
  let i = quoteIndex + 1;
  while (i < raw.length) {
    const c = raw.charCodeAt(i);
    if (c === 0x5c) {
      i += 2;
      continue;
    }
    if (c === 0x22) return i;
    i += 1;
  }
  return -1;
}

function decodeShortJsonString(
  raw: string,
  startQuote: number,
  endQuote: number,
): string | null {
  const inner = raw.slice(startQuote + 1, endQuote);
  if (!inner.includes("\\")) return inner;
  if (endQuote - startQuote > 128) return null;
  try {
    const parsed: unknown = JSON.parse(raw.slice(startQuote, endQuote + 1));
    return typeof parsed === "string" ? parsed : null;
  } catch {
    return null;
  }
}

function skipJsonComposite(raw: string, start: number): number {
  let depth = 0;
  let i = start;
  while (i < raw.length) {
    const c = raw.charCodeAt(i);
    if (c === 0x22) {
      const end = scanJsonStringEnd(raw, i);
      if (end < 0) return -1;
      i = end + 1;
      continue;
    }
    if (c === 0x7b || c === 0x5b) {
      depth += 1;
    } else if (c === 0x7d || c === 0x5d) {
      depth -= 1;
      if (depth === 0) return i + 1;
    }
    i += 1;
  }
  return -1;
}

function skipJsonPrimitive(raw: string, start: number): number {
  let i = start;
  while (i < raw.length) {
    const c = raw.charCodeAt(i);
    if (
      c === 0x2c ||
      c === 0x7d ||
      c === 0x20 ||
      c === 0x09 ||
      c === 0x0a ||
      c === 0x0d
    ) {
      return i;
    }
    i += 1;
  }
  return i;
}

function readJsonStringToken(
  raw: string,
  quoteIndex: number,
): { value: string | null; nextIndex: number } | null {
  const end = scanJsonStringEnd(raw, quoteIndex);
  if (end < 0) return null;
  return {
    value: decodeShortJsonString(raw, quoteIndex, end),
    nextIndex: end + 1,
  };
}

function skipJsonValue(raw: string, start: number): number {
  const ch = raw.charCodeAt(start);
  if (ch === 0x22) {
    const end = scanJsonStringEnd(raw, start);
    return end < 0 ? -1 : end + 1;
  }
  if (ch === 0x7b || ch === 0x5b) {
    return skipJsonComposite(raw, start);
  }
  return skipJsonPrimitive(raw, start);
}

function matchKindStringValue(
  raw: string,
  valStart: number,
  isKindKey: boolean,
): { matched: boolean; nextIndex: number } | null {
  if (isKindKey && raw.charCodeAt(valStart) === 0x22) {
    const val = readJsonStringToken(raw, valStart);
    if (!val) return null;
    return {
      matched: val.value === PENDING_ADVENTURE_ENVELOPE_KIND,
      nextIndex: val.nextIndex,
    };
  }
  const nextIndex = skipJsonValue(raw, valStart);
  return nextIndex < 0 ? null : { matched: false, nextIndex };
}

function scanTopLevelKindEntry(
  raw: string,
  start: number,
): { matched: boolean; nextIndex: number } | null {
  const keyStart = skipJsonWhitespace(raw, start);
  if (raw.charCodeAt(keyStart) !== 0x22) return null;
  const key = readJsonStringToken(raw, keyStart);
  if (!key) return null;

  const colonIndex = skipJsonWhitespace(raw, key.nextIndex);
  if (raw.charCodeAt(colonIndex) !== 0x3a) return null;

  const valStart = skipJsonWhitespace(raw, colonIndex + 1);
  return matchKindStringValue(raw, valStart, key.value === "kind");
}

function hasTopLevelPendingAdventureKind(raw: string): boolean {
  let i = skipJsonWhitespace(raw, 0);
  if (raw.charCodeAt(i) !== 0x7b) return false;
  i += 1;

  while (i < raw.length) {
    const entry = scanTopLevelKindEntry(raw, i);
    if (!entry) return false;
    if (entry.matched) return true;
    i = skipJsonWhitespace(raw, entry.nextIndex);
    if (raw.charCodeAt(i) !== 0x2c) return false;
    i += 1;
  }
  return false;
}

export function parsePendingAdventureEnvelope(
  raw: string,
): ParsePendingAdventureEnvelopeResult {
  if (typeof raw !== "string" || !raw) {
    return { status: "not_adventure" };
  }

  // Skip JSON.parse and TextEncoder on multi-MB non-adventure drafts (e.g.
  // rasterised star-system images) unless the top-level kind matches ours.
  if (raw.length > MAX_PENDING_ADVENTURE_BYTES) {
    return hasTopLevelPendingAdventureKind(raw)
      ? {
          status: "invalid",
          message:
            "The staged adventure draft exceeds the 1 MiB handoff limit.",
        }
      : { status: "not_adventure" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { status: "not_adventure" };
  }

  if (
    !isPlainRecord(parsed) ||
    parsed.kind !== PENDING_ADVENTURE_ENVELOPE_KIND
  ) {
    return { status: "not_adventure" };
  }

  if (UTF8_ENCODER.encode(raw).byteLength > MAX_PENDING_ADVENTURE_BYTES) {
    return {
      status: "invalid",
      message: "The staged adventure draft exceeds the 1 MiB handoff limit.",
    };
  }

  const unsafeReason = findUnsafePendingAdventureKey(parsed);
  if (unsafeReason) {
    return { status: "invalid", message: unsafeReason };
  }

  const validated = PendingAdventureEnvelopeSchema.safeParse(parsed);
  return validated.success
    ? { status: "ok", envelope: validated.data }
    : {
        status: "invalid",
        message: "Couldn't read the staged adventure draft.",
      };
}

function readStringTitle(record: unknown): string | null {
  if (!isPlainRecord(record)) return null;
  return typeof record.title === "string" && record.title.trim()
    ? record.title.trim()
    : null;
}

export function getPendingAdventureTitle(
  envelope: PendingAdventureEnvelope,
): string {
  const { data } = envelope;
  const direct = readStringTitle(data);
  if (direct) return direct;

  if (envelope.adventureKind === "adventure-scenario") {
    const nested =
      readStringTitle(data.scenario) ??
      readStringTitle(data.output) ??
      readStringTitle(data.canvas);
    if (nested) return nested;
    if (
      isPlainRecord(data.canvas) &&
      typeof data.canvas.name === "string" &&
      data.canvas.name.trim()
    ) {
      return data.canvas.name.trim();
    }
  }

  return "Generated Adventure";
}

function choicesStorageKey(packageId: string): string {
  return `${PENDING_ADVENTURE_CHOICES_PREFIX}${packageId.trim()}`;
}

export function readPendingAdventureChoices(
  packageId: string,
  storage: StorageLike = strictLocalStorage,
): PendingAdventureChoices | null {
  if (!packageId.trim()) return null;
  try {
    const raw = storage.getItem(choicesStorageKey(packageId));
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed) || findUnsafePendingAdventureKey(parsed)) {
      return null;
    }
    const validated = PendingAdventureChoicesSchema.safeParse(parsed);
    return validated.success ? validated.data : null;
  } catch {
    return null;
  }
}

export function writePendingAdventureChoices(
  packageId: string,
  choices: PendingAdventureChoices,
  storage: StorageLike = strictLocalStorage,
): boolean {
  if (!packageId.trim()) return false;
  if (findUnsafePendingAdventureKey(choices)) return false;
  const validated = PendingAdventureChoicesSchema.safeParse(choices);
  if (!validated.success) return false;
  try {
    storage.setItem(
      choicesStorageKey(packageId),
      JSON.stringify(validated.data),
    );
    return true;
  } catch {
    return false;
  }
}

export function clearPendingAdventureChoices(
  packageId: string,
  storage: StorageLike = strictLocalStorage,
): void {
  if (!packageId.trim()) return;
  try {
    storage.removeItem(choicesStorageKey(packageId));
  } catch {
    // Best-effort cleanup; expired/orphaned choices stay inert.
  }
}
