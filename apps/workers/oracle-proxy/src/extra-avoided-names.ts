import { resolveFlagEnvironment, type KVNamespaceLike } from "./feature-flags";
import { readRuntimeVariables } from "./runtime-variables";

/**
 * Marker emitted by `packages/generator-engine/src/naming-policy.ts`
 * (`NAME_BAN_PROMPT`). Checked in memory before touching KV so requests
 * without the naming rule pay zero KV latency.
 */
export const NAMING_RULE_MARKER = "Names must never include:";

const SYSTEM_KEYS = ["system_instruction", "systemInstruction"] as const;
const CONFIG_KEYS = ["generationConfig", "generation_config"] as const;
const CONFIG_SYSTEM_KEYS = [
  "systemInstruction",
  "system_instruction",
  "system-instruction",
] as const;

type VisitResult<T = unknown> = { matched: boolean; value: T };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function hasMarker(value: unknown): value is string {
  return typeof value === "string" && value.includes(NAMING_RULE_MARKER);
}

function appendLine(text: string, line: string | null): string {
  return line === null ? text : `${text}\n${line}`;
}

export function formatExtraAvoidedNamesLine(names: readonly string[]): string {
  if (names.length === 0) return "";
  return `Unless the user supplied them, also avoid these names: ${names.join(", ")}.`;
}

function updateFirstArrayItem<T>(
  items: T[],
  line: string | null,
  visitor: (item: T, line: string | null) => VisitResult<T>,
): VisitResult<T[]> {
  for (let i = 0; i < items.length; i++) {
    const res = visitor(items[i], line);
    if (res.matched) {
      if (line === null) return { matched: true, value: items };
      const copy = items.slice();
      copy[i] = res.value;
      return { matched: true, value: copy };
    }
  }
  return { matched: false, value: items };
}

function updateStringProperty(
  obj: Record<string, unknown>,
  key: string,
  line: string | null,
): VisitResult<Record<string, unknown>> {
  const value = obj[key];
  if (!hasMarker(value)) return { matched: false, value: obj };
  return {
    matched: true,
    value: line === null ? obj : { ...obj, [key]: appendLine(value, line) },
  };
}

function updateArrayProperty(
  obj: Record<string, unknown>,
  key: string,
  line: string | null,
  visitor: (item: unknown, line: string | null) => VisitResult,
): VisitResult<Record<string, unknown>> {
  const arr = obj[key];
  if (!Array.isArray(arr)) return { matched: false, value: obj };
  const res = updateFirstArrayItem(arr, line, visitor);
  if (!res.matched) return { matched: false, value: obj };
  return {
    matched: true,
    value: line === null ? obj : { ...obj, [key]: res.value },
  };
}

function updateTextPart(part: unknown, line: string | null): VisitResult {
  if (!isPlainObject(part)) return { matched: false, value: part };
  return updateStringProperty(part, "text", line);
}

function updateTextOrParts(value: unknown, line: string | null): VisitResult {
  if (hasMarker(value)) {
    return { matched: true, value: appendLine(value, line) };
  }
  if (!isPlainObject(value)) return { matched: false, value };
  return updateArrayProperty(value, "parts", line, updateTextPart);
}

function updateObjectKey(
  obj: Record<string, unknown>,
  key: string,
  line: string | null,
  visitor: (value: unknown, line: string | null) => VisitResult,
): VisitResult<Record<string, unknown>> {
  if (!(key in obj)) return { matched: false, value: obj };
  const res = visitor(obj[key], line);
  if (!res.matched) return { matched: false, value: obj };
  return {
    matched: true,
    value: line === null ? obj : { ...obj, [key]: res.value },
  };
}

function updateFirstKey(
  obj: Record<string, unknown>,
  keys: readonly string[],
  line: string | null,
  visitor: (value: unknown, line: string | null) => VisitResult,
): VisitResult<Record<string, unknown>> {
  for (const key of keys) {
    const res = updateObjectKey(obj, key, line, visitor);
    if (res.matched) return res;
  }
  return { matched: false, value: obj };
}

function updateMessageByRole(
  msg: unknown,
  systemOnly: boolean,
  line: string | null,
): VisitResult {
  if (!isPlainObject(msg) || (msg.role === "system") !== systemOnly) {
    return { matched: false, value: msg };
  }
  const content = updateStringProperty(msg, "content", line);
  if (content.matched) return content;
  return updateArrayProperty(msg, "parts", line, updateTextPart);
}

function updateInputItem(item: unknown, line: string | null): VisitResult {
  if (hasMarker(item)) {
    return { matched: true, value: appendLine(item, line) };
  }
  if (!isPlainObject(item)) return { matched: false, value: item };
  for (const key of ["text", "content"] as const) {
    const str = updateStringProperty(item, key, line);
    if (str.matched) return str;
  }
  for (const key of ["content", "parts"] as const) {
    const arr = updateArrayProperty(item, key, line, updateTextPart);
    if (arr.matched) return arr;
  }
  return { matched: false, value: item };
}

function updateInput(value: unknown, line: string | null): VisitResult {
  if (hasMarker(value)) {
    return { matched: true, value: appendLine(value, line) };
  }
  if (Array.isArray(value)) {
    return updateFirstArrayItem(value, line, updateInputItem);
  }
  return { matched: false, value };
}

function updateContentItem(item: unknown, line: string | null): VisitResult {
  if (!isPlainObject(item)) return { matched: false, value: item };
  return updateArrayProperty(item, "parts", line, updateTextPart);
}

function visitConfigSystemSlots(
  body: Record<string, unknown>,
  line: string | null,
): VisitResult<Record<string, unknown>> {
  for (const cfgKey of CONFIG_KEYS) {
    const cfg = body[cfgKey];
    if (!isPlainObject(cfg)) continue;
    const hit = updateFirstKey(
      cfg,
      CONFIG_SYSTEM_KEYS,
      line,
      updateTextOrParts,
    );
    if (hit.matched) {
      return {
        matched: true,
        value: line === null ? body : { ...body, [cfgKey]: hit.value },
      };
    }
  }
  return { matched: false, value: body };
}

function visitSystemSlots(
  body: Record<string, unknown>,
  line: string | null,
): VisitResult<Record<string, unknown>> {
  const direct = updateFirstKey(body, SYSTEM_KEYS, line, updateTextOrParts);
  if (direct.matched) return direct;
  const cfg = visitConfigSystemSlots(body, line);
  if (cfg.matched) return cfg;
  return updateArrayProperty(body, "messages", line, (msg, l) =>
    updateMessageByRole(msg, true, l),
  );
}

function visitUserSlots(
  body: Record<string, unknown>,
  line: string | null,
): VisitResult<Record<string, unknown>> {
  const msg = updateArrayProperty(body, "messages", line, (m, l) =>
    updateMessageByRole(m, false, l),
  );
  if (msg.matched) return msg;
  if (body.input !== undefined) {
    const input = updateObjectKey(body, "input", line, updateInput);
    if (input.matched) return input;
  }
  return updateArrayProperty(body, "contents", line, updateContentItem);
}

function visitFirstNamingRule(body: unknown, line: string | null): VisitResult {
  if (!isPlainObject(body)) return { matched: false, value: body };
  const sys = visitSystemSlots(body, line);
  if (sys.matched) return sys;
  return visitUserSlots(body, line);
}

export function bodyContainsNamingRule(body: unknown): boolean {
  return visitFirstNamingRule(body, null).matched;
}

export function injectExtraAvoidedNames<T>(
  body: T,
  names: readonly string[],
): T {
  const line = formatExtraAvoidedNamesLine(names);
  if (!line) return body;
  const res = visitFirstNamingRule(body, line);
  return res.matched ? (res.value as T) : body;
}

export async function applyExtraAvoidedNamesIfNeeded<T>(
  body: T,
  request: Request,
  env: { FEATURE_FLAGS?: KVNamespaceLike },
): Promise<T> {
  if (!bodyContainsNamingRule(body)) return body;
  const { extraAvoidedNames } = await readRuntimeVariables(
    env,
    resolveFlagEnvironment(request),
  );
  return injectExtraAvoidedNames(body, extraAvoidedNames);
}
