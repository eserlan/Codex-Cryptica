import type {
  AdventureCompileInput,
  AdventureCompileOptions,
  AdventurePreflightReport,
  CompiledAdventureJsonResult,
} from "@codex/adventure-engine";
import { downloadText } from "#lib/utils/download.js";

export type AdventureExportCompileResult =
  | Extract<CompiledAdventureJsonResult, { ok: true }>
  | {
      ok: false;
      reason: "empty-adventure-input" | "validation-failed";
      error: string;
      preflight: AdventurePreflightReport;
    };

export type TextDownloader = (
  content: string,
  filename: string,
  mimeType: string,
) => void;

/** Build a safe kebab-case `.adventure.v1.json` filename from a package title. */
export function buildAdventurePackageFilename(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
  return `${slug || "adventure"}.adventure.v1.json`;
}

/** Compile any generator, draft, or canvas input and normalize user-facing errors. */
export async function compileAdventureForExport(
  input: AdventureCompileInput,
  options: AdventureCompileOptions = {},
): Promise<AdventureExportCompileResult> {
  const { compileAdventureToJsonV1 } = await import("@codex/adventure-engine");
  const compiled = await compileAdventureToJsonV1(input, options);
  if (compiled.ok) return compiled;

  const firstFinding =
    compiled.preflight.findings[0]?.message ?? compiled.errors[0]?.message;
  const error =
    compiled.reason === "empty-adventure-input"
      ? "There is not enough adventure content to compile into Adventure JSON yet."
      : `Could not validate Adventure JSON: ${firstFinding || "check required scenes and references."}`;

  return {
    ok: false,
    reason: compiled.reason,
    error,
    preflight: compiled.preflight,
  };
}

/** Serialize and download a compiled `AdventureJsonV1` file cleanly on any browser. */
export function exportAdventurePackageFile(
  compiled: Pick<Extract<CompiledAdventureJsonResult, { ok: true }>, "package">,
  downloader: TextDownloader = downloadText,
): { filename: string } {
  const filename = buildAdventurePackageFilename(compiled.package.title);
  const content = `${JSON.stringify(compiled.package, null, 2)}\n`;
  downloader(content, filename, "application/json");
  return { filename };
}
