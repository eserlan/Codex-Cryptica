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
import {
  MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS,
  normalizePackageId,
  scanTopLevelEnvelopeMeta,
} from "./pending-adventure-json-scan.js";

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
  packageId: z
    .string()
    .trim()
    .min(1)
    .max(MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS),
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
  | { status: "invalid"; message: string; packageId?: string };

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

  const packageId = normalizePackageId(input.packageId);
  const envelope = PendingAdventureEnvelopeSchema.parse({
    kind: PENDING_ADVENTURE_ENVELOPE_KIND,
    version: 1,
    packageId: packageId ?? input.packageId,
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

function invalidEnvelopeResult(
  message: string,
  packageId?: string,
): ParsePendingAdventureEnvelopeResult {
  return packageId
    ? { status: "invalid", message, packageId }
    : { status: "invalid", message };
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
    const meta = scanTopLevelEnvelopeMeta(raw, PENDING_ADVENTURE_ENVELOPE_KIND);
    return meta.isAdventure
      ? invalidEnvelopeResult(
          "The staged adventure draft exceeds the 1 MiB handoff limit.",
          meta.packageId,
        )
      : { status: "not_adventure" };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    const meta = scanTopLevelEnvelopeMeta(raw, PENDING_ADVENTURE_ENVELOPE_KIND);
    return meta.isAdventure
      ? invalidEnvelopeResult(
          "Couldn't read the staged adventure draft.",
          meta.packageId,
        )
      : { status: "not_adventure" };
  }

  if (
    !isPlainRecord(parsed) ||
    parsed.kind !== PENDING_ADVENTURE_ENVELOPE_KIND
  ) {
    return { status: "not_adventure" };
  }

  const packageId = normalizePackageId(
    Object.hasOwn(parsed, "packageId") ? parsed.packageId : undefined,
  );
  if (UTF8_ENCODER.encode(raw).byteLength > MAX_PENDING_ADVENTURE_BYTES) {
    return invalidEnvelopeResult(
      "The staged adventure draft exceeds the 1 MiB handoff limit.",
      packageId,
    );
  }

  const unsafeReason = findUnsafePendingAdventureKey(parsed);
  if (unsafeReason) {
    return invalidEnvelopeResult(unsafeReason, packageId);
  }

  const validated = PendingAdventureEnvelopeSchema.safeParse(parsed);
  return validated.success
    ? { status: "ok", envelope: validated.data }
    : invalidEnvelopeResult(
        "Couldn't read the staged adventure draft.",
        packageId,
      );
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

function choicesStorageKey(packageId: string): string | null {
  const normalized = normalizePackageId(packageId);
  return normalized ? `${PENDING_ADVENTURE_CHOICES_PREFIX}${normalized}` : null;
}

export function readPendingAdventureChoices(
  packageId: string,
  storage: StorageLike = strictLocalStorage,
): PendingAdventureChoices | null {
  const key = choicesStorageKey(packageId);
  if (!key) return null;
  try {
    const raw = storage.getItem(key);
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
  const key = choicesStorageKey(packageId);
  if (!key) return false;
  if (findUnsafePendingAdventureKey(choices)) return false;
  const validated = PendingAdventureChoicesSchema.safeParse(choices);
  if (!validated.success) return false;
  try {
    storage.setItem(key, JSON.stringify(validated.data));
    return true;
  } catch {
    return false;
  }
}

export function clearPendingAdventureChoices(
  packageId: string,
  storage: StorageLike = strictLocalStorage,
): void {
  const key = choicesStorageKey(packageId);
  if (!key) return;
  try {
    storage.removeItem(key);
  } catch {
    // Best-effort cleanup; expired/orphaned choices stay inert.
  }
}
