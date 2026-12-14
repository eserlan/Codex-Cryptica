/**
 * Audit built-in public generator roles and ancestries against the artwork
 * vocabulary (bundled by default, or an exported vocabulary/draft JSON).
 *
 *   bun scripts/check-generator-artwork-vocab.ts [--vocabulary <path>] [--strict] [--json]
 *
 * Exit codes:
 *   0 = pass
 *   1 = vocabulary drift detected
 *   2 = invalid arguments or unreadable/invalid vocabulary file
 */

import { readFileSync, statSync } from "node:fs";
import { parseArgs } from "node:util";
import {
  auditGeneratorVocab,
  formatGeneratorVocabDriftReport,
  type GeneratorVocabDriftReport,
} from "../packages/adventure-artwork-engine/src/generator-vocab-drift";
import {
  ArtworkVocabularyDocumentSchema,
  MAX_VOCABULARY_DOCUMENT_BYTES,
  compileArtworkVocabulary,
  type ArtworkVocabulary,
} from "../packages/adventure-artwork-engine/src/vocabulary";
import {
  KNOWN_UNMAPPED_GENERATOR_VOCAB,
  buildGeneratorVocabAuditInput,
} from "../packages/generator-engine/src/public-npc-vocab-baseline";

const USAGE =
  "Usage: bun scripts/check-generator-artwork-vocab.ts [--vocabulary <path>] [--strict] [--json]";

export interface CliResult {
  readonly exitCode: 0 | 1 | 2;
  readonly stdout: string;
  readonly stderr: string;
  readonly report?: GeneratorVocabDriftReport;
}

function readJsonFile(
  path: string,
): { ok: true; data: unknown } | { ok: false; message: string } {
  let rawText: string;
  try {
    if (statSync(path).size > MAX_VOCABULARY_DOCUMENT_BYTES) {
      return {
        ok: false,
        message: `Vocabulary file exceeds ${MAX_VOCABULARY_DOCUMENT_BYTES} bytes.`,
      };
    }
    rawText = readFileSync(path, "utf8");
  } catch {
    return { ok: false, message: `Cannot read vocabulary file: ${path}` };
  }

  try {
    return { ok: true, data: JSON.parse(rawText) };
  } catch {
    return { ok: false, message: `Invalid JSON in vocabulary file: ${path}` };
  }
}

function unwrapVocabularyDocument(parsedJson: unknown): unknown {
  const isWrapped =
    parsedJson !== null &&
    typeof parsedJson === "object" &&
    !Array.isArray(parsedJson) &&
    "document" in parsedJson;
  return isWrapped
    ? (parsedJson as { document: unknown }).document
    : parsedJson;
}

function loadVocabularyFile(
  path: string,
):
  | { ok: true; vocabulary: ArtworkVocabulary }
  | { ok: false; message: string } {
  const json = readJsonFile(path);
  if (!json.ok) return json;

  const doc = ArtworkVocabularyDocumentSchema.safeParse(
    unwrapVocabularyDocument(json.data),
  );
  if (!doc.success) {
    const issue = doc.error.issues[0];
    const where = issue?.path.join(".") || "document";
    return {
      ok: false,
      message: `Invalid artwork vocabulary schema (${where}: ${issue?.message ?? "invalid"}).`,
    };
  }

  return { ok: true, vocabulary: compileArtworkVocabulary(doc.data) };
}

interface ParsedCliArgs {
  vocabulary?: string;
  strict: boolean;
  json: boolean;
  help: boolean;
}

function parseCliArguments(
  argv: readonly string[],
): { ok: true; values: ParsedCliArgs } | { ok: false; result: CliResult } {
  try {
    const parsed = parseArgs({
      args: [...argv],
      allowPositionals: true,
      options: {
        vocabulary: { type: "string" },
        strict: { type: "boolean", default: false },
        json: { type: "boolean", default: false },
        help: { type: "boolean", default: false },
      },
    });
    if (parsed.positionals.length > 0) {
      return {
        ok: false,
        result: {
          exitCode: 2,
          stdout: "",
          stderr: `Unexpected positional arguments: ${parsed.positionals.join(" ")}\n${USAGE}`,
        },
      };
    }
    return { ok: true, values: parsed.values as ParsedCliArgs };
  } catch (error) {
    const msg = error instanceof Error ? error.message : "Invalid arguments";
    return {
      ok: false,
      result: { exitCode: 2, stdout: "", stderr: `${msg}\n${USAGE}` },
    };
  }
}

function isReportPassing(
  report: GeneratorVocabDriftReport,
  values: ParsedCliArgs,
): { ok: boolean; staleBlocked: boolean } {
  const staleBlocked = !values.vocabulary && !values.strict;
  const missing = values.strict ? report.missing : report.unacknowledgedMissing;
  const ok =
    missing.length === 0 &&
    (!staleBlocked || report.staleAcknowledged.length === 0);
  return { ok, staleBlocked };
}

function formatTextReport(
  report: GeneratorVocabDriftReport,
  ok: boolean,
  staleBlocked: boolean,
  vocabulary: ArtworkVocabulary | undefined,
): string {
  const label = vocabulary
    ? `${vocabulary.label} (${vocabulary.fingerprint.slice(0, 12)})`
    : "bundled";
  const showStaleHint =
    !ok && staleBlocked && report.staleAcknowledged.length > 0;
  const hint = showStaleHint
    ? "\nNote: remove covered keys from KNOWN_UNMAPPED_GENERATOR_VOCAB in packages/generator-engine/src/public-npc-vocab-baseline.ts."
    : "";
  return `Vocabulary: ${label}\n${formatGeneratorVocabDriftReport(report)}${hint}`;
}

function formatCliReportResult(
  report: GeneratorVocabDriftReport,
  values: ParsedCliArgs,
  vocabulary: ArtworkVocabulary | undefined,
): CliResult {
  const { ok, staleBlocked } = isReportPassing(report, values);
  const exitCode = ok ? 0 : 1;
  if (values.json) {
    const payload = {
      ok,
      strict: values.strict,
      vocabularyLabel: vocabulary?.label ?? "bundled",
      report,
    };
    return {
      exitCode,
      stdout: JSON.stringify(payload, null, 2),
      stderr: "",
      report,
    };
  }
  return {
    exitCode,
    stdout: formatTextReport(report, ok, staleBlocked, vocabulary),
    stderr: "",
    report,
  };
}

export function runGeneratorVocabCli(argv: readonly string[]): CliResult {
  const parsed = parseCliArguments(argv);
  if (!parsed.ok) return parsed.result;
  if (parsed.values.help) return { exitCode: 0, stdout: USAGE, stderr: "" };

  let vocabulary: ArtworkVocabulary | undefined;
  if (parsed.values.vocabulary !== undefined) {
    const loaded = loadVocabularyFile(parsed.values.vocabulary);
    if (!loaded.ok) return { exitCode: 2, stdout: "", stderr: loaded.message };
    vocabulary = loaded.vocabulary;
  }

  const report = auditGeneratorVocab(buildGeneratorVocabAuditInput(), {
    vocabulary,
    acknowledged: KNOWN_UNMAPPED_GENERATOR_VOCAB,
  });
  return formatCliReportResult(report, parsed.values, vocabulary);
}

if (import.meta.main) {
  const result = runGeneratorVocabCli(process.argv.slice(2));
  if (result.stdout) console.log(result.stdout);
  if (result.stderr) console.error(result.stderr);
  process.exit(result.exitCode);
}
