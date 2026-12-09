import { extractValidatedAnswerPages } from "./discover-shared";
import type { AnswerConfigInput } from "./schema";

const pageModules = import.meta.glob<
  Record<string, AnswerConfigInput | undefined>
>(
  [
    "./pages/*.ts",
    "!./pages/index.ts",
    "!./pages/metadata.ts",
    "!./pages/related.ts",
    "!./pages/*.test.ts",
    "!./pages/*.spec.ts",
  ],
  { eager: true },
);

/** Discovers and validates all published answer page configs via Vite glob. */
export function discoverAnswerPages(): AnswerConfigInput[] {
  return extractValidatedAnswerPages(
    Object.entries(pageModules).map(([modulePath, module]) => ({
      fileName: modulePath.replace(/^\.\/pages\//, ""),
      module,
    })),
  );
}
