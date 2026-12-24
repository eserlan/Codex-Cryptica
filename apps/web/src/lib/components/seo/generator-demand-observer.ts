import { captureGenerator } from "./generator-artwork-subjects";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import type { ValidSlug } from "./generator-slugs";
import type { GeneratorArtworkReporter } from "./generator-artwork-report";
import {
  createBaseSubjectDiagnostic,
  createRunSkipDiagnostic,
  extractRawCueSnapshot,
  type ArtworkCueDiagnostic,
} from "./generator-artwork-diagnostics";

const ARTWORK_ADAPTER_SLUGS = new Set<ValidSlug>([
  "npc",
  "dnd-npc",
  "settlement",
  "tavern",
  "social-hub",
  "creature",
  "alien-race",
  "dungeon-generator",
  "bbeg-generator",
  "ship-generator",
  "business",
  "one-shot-adventure-generator",
  "adventure-generator",
  "adventure-idea-generator",
]);

export interface DemandObserverOptions {
  onDiagnostic?: (snapshot: ArtworkCueDiagnostic | null) => void;
  isInspectEnabled?: () => boolean;
}

export function createDemandObserver(options: DemandObserverOptions = {}) {
  let reporter: GeneratorArtworkReporter | undefined;
  let active: { slug: ValidSlug; controller: AbortController } | undefined;
  let lastDiagnosticSlug: ValidSlug | undefined;

  const emitDiagnostic = (
    slug: ValidSlug,
    snapshot: ArtworkCueDiagnostic | null,
  ) => {
    lastDiagnosticSlug = snapshot ? slug : undefined;
    options.onDiagnostic?.(snapshot);
  };

  return {
    dispose(slug: ValidSlug) {
      const wasActive = active?.slug === slug;
      const hadDiagnostic = lastDiagnosticSlug === slug;
      if (wasActive) {
        active!.controller.abort();
        active = undefined;
        reporter = undefined;
      }
      if (wasActive || hadDiagnostic) {
        emitDiagnostic(slug, null);
      }
    },
    recordSkip(
      slug: ValidSlug,
      theme: string,
      reason: "forceAI skipped" | "automatic skipped",
    ) {
      if (!options.isInspectEnabled?.()) return;
      emitDiagnostic(slug, createRunSkipDiagnostic({ slug, theme, reason }));
    },
    begin(...args: Parameters<typeof captureGenerator>) {
      const [slug, , theme] = args;
      const project = captureGenerator(...args);
      if (!project) {
        if (options.isInspectEnabled?.()) {
          emitDiagnostic(
            slug,
            createRunSkipDiagnostic({
              slug,
              theme,
              reason: ARTWORK_ADAPTER_SLUGS.has(slug)
                ? "invalid genre"
                : "no adapter for slug",
            }),
          );
        }
        return;
      }
      active ??= { slug, controller: new AbortController() };
      const signal = active.controller.signal;
      const key = {};
      return (result: GeneratorOutput) => {
        const raw = extractRawCueSnapshot(result);
        const batch = project(result);
        if (!batch) {
          if (options.isInspectEnabled?.()) {
            emitDiagnostic(
              slug,
              createRunSkipDiagnostic({
                slug,
                theme,
                raw,
                reason: "missing title or content",
              }),
            );
          }
          return;
        }
        if (signal.aborted) {
          if (options.isInspectEnabled?.()) {
            emitDiagnostic(
              slug,
              createRunSkipDiagnostic({
                slug,
                theme,
                genre: batch.genre,
                raw,
                reason: "aborted",
              }),
            );
          }
          return;
        }
        if (options.isInspectEnabled?.()) {
          emitDiagnostic(
            slug,
            createRunSkipDiagnostic({
              slug,
              theme,
              genre: batch.genre,
              raw,
              subjects: batch.subjects.map((subject) => ({
                ...createBaseSubjectDiagnostic(subject, "pending"),
                postStatus: "pending",
              })),
              postStatus: "pending",
              reason: "pending",
            }),
          );
        }
        void import("./generator-artwork-report")
          .then((module) => {
            if (signal.aborted) {
              if (options.isInspectEnabled?.()) {
                emitDiagnostic(
                  slug,
                  createRunSkipDiagnostic({
                    slug,
                    theme,
                    genre: batch.genre,
                    raw,
                    reason: "aborted",
                  }),
                );
              }
              return;
            }
            reporter ??= module.browserReporter({
              onDiagnostic: (snapshot) => emitDiagnostic(slug, snapshot),
            });
            return reporter.report(key, batch, signal, { slug, theme, raw });
          })
          .catch(() => {});
      };
    },
  };
}
