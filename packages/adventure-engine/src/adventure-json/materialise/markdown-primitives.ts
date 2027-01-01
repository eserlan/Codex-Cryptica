import type { SourceReference } from "../schema";
import { escapeEntryText, formatFencedCodeBlock } from "./labels-and-ids";

const esc = escapeEntryText;
const fcb = formatFencedCodeBlock;

export const optLine = (cond: unknown, fn: () => string) => (cond ? fn() : "");

export const mdKv = (label: string, val: string | undefined) =>
  val ? `**${label}:** ${esc(val)}` : "";

export const mdJoin = (parts: readonly string[]) =>
  parts.filter(Boolean).join("\n\n");

export const mdSec = (h: string, lines: readonly string[]) =>
  lines.length ? `### ${h}\n${lines.join("\n")}` : "";

export const mdUnknown = (u: Record<string, unknown> | undefined) =>
  u && Object.keys(u).length
    ? `### Preserved Unknown Fields\n${fcb(JSON.stringify(u, null, 2), "json")}`
    : "";

export function formatSourceRefLine(ref: SourceReference | undefined): string {
  if (!ref) return "";
  const p =
    ref.page === undefined
      ? ""
      : ref.pageEnd && ref.pageEnd !== ref.page
        ? `pp. ${ref.page}-${ref.pageEnd}`
        : `p. ${ref.page}`;
  return mdKv(
    "Source ref",
    [ref.section, ref.chapter, p, ref.anchor, ref.textQuote]
      .filter(Boolean)
      .join(" · ") || undefined,
  );
}
