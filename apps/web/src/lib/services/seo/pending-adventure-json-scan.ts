export const MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS = 128;

type TopLevelEnvelopeMeta = {
  isAdventure: boolean;
  packageId?: string;
};

export function normalizePackageId(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  const trimmed = value.trim();
  return trimmed && trimmed.length <= MAX_PENDING_ADVENTURE_PACKAGE_ID_CHARS
    ? trimmed
    : undefined;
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
  if (endQuote - startQuote > 1024) return null;
  const inner = raw.slice(startQuote + 1, endQuote);
  if (!inner.includes("\\")) return inner;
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

function readTopLevelValue(
  raw: string,
  valStart: number,
  key: string | null,
  expectedKind: string,
  meta: TopLevelEnvelopeMeta,
): number {
  if (key === "kind") meta.isAdventure = false;
  if (key === "packageId") meta.packageId = undefined;
  if (
    (key === "kind" || key === "packageId") &&
    raw.charCodeAt(valStart) === 0x22
  ) {
    const val = readJsonStringToken(raw, valStart);
    if (!val) return -1;
    if (key === "kind") {
      meta.isAdventure = val.value === expectedKind;
    } else {
      meta.packageId = normalizePackageId(val.value);
    }
    return val.nextIndex;
  }
  return skipJsonValue(raw, valStart);
}

/**
 * Scans only depth-1 keys of a JSON object string to detect `kind` and recover
 * a bounded `packageId` without running `JSON.parse` on multi-MB payloads.
 */
export function scanTopLevelEnvelopeMeta(
  raw: string,
  expectedKind: string,
): TopLevelEnvelopeMeta {
  const meta: TopLevelEnvelopeMeta = { isAdventure: false };
  let i = skipJsonWhitespace(raw, 0);
  if (raw.charCodeAt(i) !== 0x7b) return meta;
  i += 1;

  while (i < raw.length) {
    const keyStart = skipJsonWhitespace(raw, i);
    if (raw.charCodeAt(keyStart) !== 0x22) break;
    const key = readJsonStringToken(raw, keyStart);
    if (!key) break;
    const colonIndex = skipJsonWhitespace(raw, key.nextIndex);
    if (raw.charCodeAt(colonIndex) !== 0x3a) break;
    const valStart = skipJsonWhitespace(raw, colonIndex + 1);
    const nextIndex = readTopLevelValue(
      raw,
      valStart,
      key.value,
      expectedKind,
      meta,
    );
    if (nextIndex < 0) break;
    if (meta.isAdventure && meta.packageId !== undefined) break;
    i = skipJsonWhitespace(raw, nextIndex);
    if (raw.charCodeAt(i) !== 0x2c) break;
    i += 1;
  }
  return meta;
}
