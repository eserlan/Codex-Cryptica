import {
  extractValidatedAnswerMetadata,
  type AnswerMetadataDiscoveryResult,
  type AnswerMetadataModule,
} from "./discover-shared";

const metadataModules = import.meta.glob<AnswerMetadataModule>(
  [
    "./pages/metadata/*.ts",
    "!./pages/metadata/*.test.ts",
    "!./pages/metadata/*.spec.ts",
  ],
  { eager: true },
);

/** Discovers and validates all per-slug answer metadata via Vite glob. */
export function discoverAnswerMetadata(): AnswerMetadataDiscoveryResult {
  return extractValidatedAnswerMetadata(
    Object.entries(metadataModules).map(([modulePath, module]) => ({
      fileName: modulePath.replace(/^\.\/pages\/metadata\//, ""),
      module,
    })),
  );
}
