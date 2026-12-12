import { captureGenerator } from "./generator-artwork-subjects";
import type { GeneratorOutput } from "#lib/services/seo/generator-engine";
import type { ValidSlug } from "./generator-slugs";
import type { GeneratorArtworkReporter } from "./generator-artwork-report";

export function createDemandObserver() {
  let reporter: GeneratorArtworkReporter | undefined;
  let active: { slug: ValidSlug; controller: AbortController } | undefined;
  return {
    dispose(slug: ValidSlug) {
      if (active?.slug === slug) {
        active.controller.abort();
        active = undefined;
        reporter = undefined;
      }
    },
    begin(...args: Parameters<typeof captureGenerator>) {
      const project = captureGenerator(...args);
      if (!project) return;
      active ??= { slug: args[0], controller: new AbortController() };
      const signal = active.controller.signal;
      const key = {};
      return (result: GeneratorOutput) => {
        const batch = project(result);
        if (!batch || signal.aborted) return;
        void import("./generator-artwork-report")
          .then((module) => {
            if (signal.aborted) return;
            reporter ??= module.browserReporter();
            return reporter.report(key, batch, signal);
          })
          .catch(() => {});
      };
    },
  };
}
