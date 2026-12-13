import type { StatSheetField } from "schema";
import type { EsserIssue } from "./esser-build";

/** Shared parsing for ESSER sheet values. Internal to the ESSER modules. */

export type Row = NonNullable<StatSheetField["rows"]>[number];

export function toNumber(value: unknown): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value.trim().replace(/^\+/, ""));
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function isBlank(value: unknown): boolean {
  return (
    value === undefined ||
    value === null ||
    (typeof value === "string" && value.trim() === "")
  );
}

export function cellText(row: Row, key: string): string {
  const value = row[key];
  return typeof value === "string" || typeof value === "number"
    ? String(value).trim()
    : "";
}

/**
 * Reads a number field. Blank means `fallback` silently; anything else that
 * is not a number also means `fallback`, and is reported.
 */
export function readNumber(
  raw: unknown,
  fallback: number,
  report: () => EsserIssue,
  issues: EsserIssue[],
): number {
  const n = toNumber(raw);
  if (n === null && !isBlank(raw)) issues.push(report());
  return n ?? fallback;
}
