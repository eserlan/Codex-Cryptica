import {
  MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
  VaultGraphAnalysisLimitError,
} from "schema";

export const SKEW_MS = 500;

export const MAX_DIAGNOSTICS_OPFS_BYTES = 16 * 1024 * 1024;

const utf8Encoder = new TextEncoder();

export function measureUtf8Bytes(text: string | undefined): number {
  return text ? utf8Encoder.encode(text).byteLength : 0;
}

export function recordScanBytes(
  file: File,
  scannedBytes: number,
  maxBytes: number,
): number {
  const fileSize = Number.isFinite(file.size) ? Math.max(0, file.size) : 0;
  const nextTotal = scannedBytes + fileSize;
  if (nextTotal > maxBytes) {
    throw new VaultGraphAnalysisLimitError("entities", nextTotal, maxBytes);
  }
  return nextTotal;
}

export function consumeDiagnosticOpfsBytes(
  file: File,
  budget: { used: number },
): void {
  const fileSize = Number.isFinite(file.size) ? Math.max(0, file.size) : 0;
  const nextTotal = budget.used + fileSize;
  if (nextTotal > MAX_DIAGNOSTICS_OPFS_BYTES) {
    throw new VaultGraphAnalysisLimitError(
      "entities",
      nextTotal,
      MAX_DIAGNOSTICS_OPFS_BYTES,
    );
  }
  budget.used = nextTotal;
}

export function consumeDiagnosticEdgeBudget(
  connections: unknown,
  budget: { used: number },
): void {
  const count = Array.isArray(connections) ? connections.length : 0;
  const nextTotal = budget.used + count;
  if (nextTotal > MAX_GRAPH_ANALYSIS_EXAMINED_EDGES) {
    throw new VaultGraphAnalysisLimitError(
      "edges",
      nextTotal,
      MAX_GRAPH_ANALYSIS_EXAMINED_EDGES,
    );
  }
  budget.used = nextTotal;
}
