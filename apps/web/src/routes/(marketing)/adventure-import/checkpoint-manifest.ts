export interface CheckpointPageRange {
  from: number;
  to: number;
}

export interface CheckpointOwnedEntry {
  id: string;
  collection: string;
  page?: number;
  anchor?: string;
}

export interface CheckpointSection {
  key: string;
  title: string;
  pages?: CheckpointPageRange;
  anchor?: string;
  idPrefix: string;
  chunkFile: string;
  owns: CheckpointOwnedEntry[];
  expectedCounts: Record<string, number>;
}

export interface CheckpointSharedId {
  id: string;
  collection: string;
  owner: string;
}

export interface CheckpointManifest {
  kind: "codex-cryptica.adventure-checkpoint";
  manifestVersion: 1;
  status: "partial" | "failed" | "complete";
  metadata: Record<string, unknown>;
  source: {
    fileName: string;
    pageCount: number | null;
    unreadable: Array<Record<string, unknown>>;
  };
  sections: CheckpointSection[];
  sharedIds: CheckpointSharedId[];
  completed: Array<Record<string, unknown>>;
  pending: Array<Record<string, unknown>>;
  gaps: Array<Record<string, unknown>>;
}

export type ReconcileManifestsResult =
  | { ok: true; manifest: CheckpointManifest; errors: [] }
  | { ok: false; manifest: null; errors: string[] };
