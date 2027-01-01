import { escapeEntryText } from "../creature-proposals";
import type {
  ExistingEntitySummary,
  MaterialisationError,
  SourceRole,
} from "./types";

export { escapeEntryText };

export const MAX_ENTITY_LABEL_CHARS = 64;
export const MAX_ADVENTURE_SLUG_CHARS = 48;

const ADVENTURE_LABEL_PREFIX = "adventure:";
const CONTROL_CHAR_RE = /[\r\n\0]/;
const UNSAFE_KEYS = new Set(["__proto__", "constructor", "prototype"]);

function shortHexDigest(input: string): string {
  let acc = 0x811c9dc5;
  for (const ch of input) {
    acc = Math.imul(acc ^ ch.codePointAt(0)!, 0x01000193);
  }
  return (acc >>> 0).toString(16).padStart(8, "0");
}

export function normalizeEntityLabel(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (
    !trimmed ||
    trimmed.length > MAX_ENTITY_LABEL_CHARS ||
    CONTROL_CHAR_RE.test(trimmed)
  ) {
    return null;
  }
  return trimmed.toLowerCase();
}

export function normalizeEntityLabels(
  raw: readonly unknown[] | undefined | null,
): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  for (const item of raw) {
    const label = normalizeEntityLabel(item);
    if (label !== null) seen.add(label);
  }
  return [...seen];
}

export function slugifyAdventurePart(raw: string, maxLen: number): string {
  const cleaned = raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .replace(/-{2,}/g, "-");
  if (!cleaned) return shortHexDigest(raw || "adventure");
  return cleaned.slice(0, maxLen).replace(/-+$/g, "") || shortHexDigest(raw);
}

function isEntityOwnedByPackage(
  entity: ExistingEntitySummary,
  packageId: string,
  packageHash: string,
  forceNewCopy: boolean,
): boolean {
  if (forceNewCopy || !entity.adventureSource) return false;
  return (
    entity.adventureSource.packageId === packageId &&
    entity.adventureSource.packageHash === packageHash
  );
}

function collectLabelOwnership(
  existingEntities: readonly ExistingEntitySummary[],
  packageId: string,
  packageHash: string,
  forceNewCopy: boolean,
) {
  const foreignLabels = new Set<string>();
  const claimedLabels = new Set<string>();
  const matchingLabels: string[] = [];
  for (const entity of existingEntities) {
    if (!isEntityOwnedByPackage(entity, packageId, packageHash, forceNewCopy)) {
      for (const lbl of normalizeEntityLabels(entity.labels))
        foreignLabels.add(lbl);
      const claimed = normalizeEntityLabel(
        entity.adventureSource?.adventureLabel,
      );
      if (claimed) claimedLabels.add(claimed);
      continue;
    }
    const preferred = normalizeEntityLabel(
      entity.adventureSource?.adventureLabel,
    );
    if (preferred?.startsWith(ADVENTURE_LABEL_PREFIX))
      matchingLabels.push(preferred);
  }
  return { foreignLabels, claimedLabels, matchingLabels };
}

function formatSuffixedLabel(slug: string, suffix: string): string {
  const maxSlug =
    MAX_ENTITY_LABEL_CHARS - ADVENTURE_LABEL_PREFIX.length - suffix.length;
  const body =
    slug.slice(0, Math.max(1, maxSlug)).replace(/-+$/g, "") ||
    shortHexDigest(slug).slice(0, Math.max(1, maxSlug));
  return `${ADVENTURE_LABEL_PREFIX}${body}${suffix}`;
}

function findAvailableHashLabel(
  slug: string,
  foreignLabels: Set<string>,
  seed: string,
): string {
  const baseHash = shortHexDigest(seed);
  for (let salt = 0; salt < 1000; salt += 1) {
    const hashTag =
      salt === 0 ? baseHash : shortHexDigest(`${baseHash}:${salt}`);
    const candidate = formatSuffixedLabel(slug, `-${hashTag}`);
    if (!foreignLabels.has(candidate)) return candidate;
  }
  return `${ADVENTURE_LABEL_PREFIX}${baseHash}`;
}

export interface AllocateAdventureLabelOptions {
  title: string;
  packageId: string;
  packageHash: string;
  existingEntities: readonly ExistingEntitySummary[];
  forceNewCopy?: boolean;
}

export function allocateAdventureLabel(
  options: AllocateAdventureLabelOptions,
): string {
  const forceNewCopy = options.forceNewCopy === true;
  const { foreignLabels, claimedLabels, matchingLabels } =
    collectLabelOwnership(
      options.existingEntities,
      options.packageId,
      options.packageHash,
      forceNewCopy,
    );
  if (!forceNewCopy) {
    // The first save picked a label nothing else had. Entries without a source
    // record got it since then, by being reused or by hand, so only another
    // adventure's own label blocks using it again.
    const reusable = matchingLabels.find((lbl) => !claimedLabels.has(lbl));
    if (reusable) return reusable;
  }
  const slug = slugifyAdventurePart(
    options.title || options.packageId,
    MAX_ADVENTURE_SLUG_CHARS,
  );
  const base = `${ADVENTURE_LABEL_PREFIX}${slug}`;
  if (!foreignLabels.has(base)) return base;

  for (let n = 2; n <= 9999; n += 1) {
    const candidate = formatSuffixedLabel(slug, `-${n}`);
    if (!foreignLabels.has(candidate)) return candidate;
  }
  return findAvailableHashLabel(
    slug,
    foreignLabels,
    `${options.packageId}:${options.packageHash}`,
  );
}

export function buildNodeKey(role: SourceRole, sourceId: string): string {
  return `${role}:${sourceId}`;
}

export function buildVaultConnectionDedupeKey(
  targetRef: string,
  type: string,
  label = "",
): string {
  return `${targetRef}::${type.trim().toLowerCase()}::${label.trim().toLowerCase()}`;
}

export function formatFencedCodeBlock(
  content: string,
  language = "json",
): string {
  let maxRun = 0;
  for (const run of content.match(/`+/g) ?? []) {
    if (run.length > maxRun) maxRun = run.length;
  }
  const fence = "`".repeat(Math.max(3, maxRun + 1));
  return `${fence}${language}\n${content}\n${fence}`;
}

export function formatInlineCode(content: string): string {
  let maxRun = 0;
  for (const run of content.match(/`+/g) ?? []) {
    if (run.length > maxRun) maxRun = run.length;
  }
  const ticks = "`".repeat(maxRun + 1);
  const padded =
    content.startsWith("`") || content.endsWith("`") ? ` ${content} ` : content;
  return `${ticks}${padded}${ticks}`;
}

function formatJsonPath(parent: string, key: string | number): string {
  if (typeof key === "number") return `${parent}[${key}]`;
  return parent ? `${parent}.${key}` : key;
}

function pushObjectChildren(
  record: Record<string, unknown>,
  path: string,
  stack: Array<{ value: unknown; path: string }>,
): MaterialisationError | null {
  const keys = Object.getOwnPropertyNames(record);
  for (const key of keys) {
    if (UNSAFE_KEYS.has(key)) {
      const full = formatJsonPath(path, key);
      return {
        code: "UNSAFE_KEY",
        message: `Disallowed prototype-pollution key "${key}" at ${full}.`,
        path: full,
      };
    }
  }
  for (let i = keys.length - 1; i >= 0; i -= 1) {
    const key = keys[i]!;
    stack.push({ value: record[key], path: formatJsonPath(path, key) });
  }
  return null;
}

export function findUnsafeKeyError(
  root: unknown,
  rootPath = "",
): MaterialisationError | null {
  const stack: Array<{ value: unknown; path: string }> = [
    { value: root, path: rootPath },
  ];
  const seen = new Set<object>();
  while (stack.length > 0) {
    const { value, path } = stack.pop()!;
    if (!value || typeof value !== "object" || seen.has(value)) continue;
    seen.add(value);
    if (Array.isArray(value)) {
      for (let i = value.length - 1; i >= 0; i -= 1) {
        stack.push({ value: value[i], path: formatJsonPath(path, i) });
      }
      continue;
    }
    const err = pushObjectChildren(
      value as Record<string, unknown>,
      path,
      stack,
    );
    if (err) return err;
  }
  return null;
}

export function assertNoUnsafeKeys(root: unknown, rootPath = ""): void {
  const err = findUnsafeKeyError(root, rootPath);
  if (err) throw new Error(err.message);
}
