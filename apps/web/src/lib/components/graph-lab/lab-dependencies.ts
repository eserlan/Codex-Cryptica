import {
  BloodKernel,
  TypeScriptKernel,
  type LabGraph,
  type LabNode,
} from "graph-lab-engine";
import layoutUrl from "graph-lab-engine/wasm/layout.wasm?url";
import { getGraphStyles, isLargeGraphSize } from "graph-engine";
import {
  deriveEntityTypePalette,
  loadSilhouetteImageUrl,
  type Category,
  type Entity,
  type StylingTemplate,
} from "schema";
import { resolveLibraryArt } from "#lib/services/library-artwork.js";
import type { vault as vaultStore } from "#lib/stores/vault.svelte.js";
import type { SessionDependencies } from "./graph-lab-session.svelte";
import { loadArt } from "./lab-art";
import type { LabColours, NodeArt } from "./lab-renderer";

export interface LabContext {
  host(): HTMLElement;
  theme(): StylingTemplate;
  categories(): Category[];
  vault: Pick<
    typeof vaultStore,
    "entities" | "resolveThumbnailUrl" | "releaseThumbnailUrl"
  >;
}

let layoutModule: Promise<WebAssembly.Module> | undefined;

async function loadLayout(): Promise<WebAssembly.Module> {
  layoutModule ??= fetch(layoutUrl).then(async (response) => {
    if (!response.ok) throw new Error(`Layout: HTTP ${response.status}`);
    return WebAssembly.compile(await response.arrayBuffer());
  });
  try {
    return await layoutModule;
  } catch (error) {
    // Let the next attempt download it again.
    layoutModule = undefined;
    throw error;
  }
}

function labColours(
  theme: StylingTemplate,
  categories: Category[],
): LabColours {
  const palette = deriveEntityTypePalette(theme, categories);
  const { tokens, graph } = theme;
  const plain = { fill: tokens.surface, border: tokens.primary };
  return {
    background: tokens.background,
    text: tokens.text,
    edge: graph.edgeColor,
    highlight: tokens.accent,
    font: tokens.fontHeader,
    node: (type) => palette[type] ?? plain,
  };
}

/** The picture the main graph would show: a portrait, or else a silhouette. */
async function resolveArt(
  { vault, theme, categories }: LabContext,
  node: LabNode,
  useThumbnail: (path: string) => void,
): Promise<NodeArt | null> {
  if (node.image) {
    useThumbnail(node.image);
    const url = await vault.resolveThumbnailUrl(node.image);
    if (url) return { url, silhouette: false };
  }
  const entity: Entity | undefined = vault.entities[node.id];
  const { glyph } = await resolveLibraryArt(
    {
      title: node.label,
      type: node.type,
      labels: entity?.labels,
      silhouette: entity?.silhouette,
    },
    theme().id,
    "silhouettes-only",
  );
  if (!glyph) return null;
  const tone = deriveEntityTypePalette(theme(), categories())[node.type];
  const url = await loadSilhouetteImageUrl(
    glyph,
    tone?.glyph ?? theme().tokens.primary,
  );
  return url ? { url, silhouette: true } : null;
}

export function createLabDependencies(
  context: LabContext,
): SessionDependencies {
  const { host, theme, categories, vault } = context;
  return {
    async createKernel(engine, graph) {
      return engine === "blood"
        ? new BloodKernel(await loadLayout(), graph)
        : new TypeScriptKernel(graph);
    },
    async createRenderer(name, graph, xy, size) {
      const options = { host: host(), graph, xy, size };
      if (name === "three") {
        const { ThreeRenderer } = await import("./three-renderer");
        return new ThreeRenderer(options, labColours(theme(), categories()));
      }
      const { CytoscapeRenderer } = await import("./cytoscape-renderer");
      return CytoscapeRenderer.create(options, mainGraphStyle(graph, context));
    },
    async loadArt(graph, show, signal) {
      const thumbnails: string[] = [];
      signal.addEventListener("abort", () => {
        for (const path of thumbnails.splice(0))
          vault.releaseThumbnailUrl(path);
      });
      await loadArt(
        graph,
        (node) =>
          resolveArt(context, node, (path) => {
            thumbnails.push(path);
          }),
        show,
        signal,
      );
    },
    requestFrame: (run) => requestAnimationFrame(run),
    cancelFrame: (id) => cancelAnimationFrame(id),
    now: () => performance.now(),
  };
}

/** Large graphs get the main graph's cheaper styling, as they do there. */
function mainGraphStyle(graph: LabGraph, context: LabContext) {
  const isLarge = isLargeGraphSize(graph.nodes.length, graph.links.length);
  return getGraphStyles(
    context.theme(),
    context.categories(),
    !isLarge,
    false,
    true,
    isLarge,
    false,
  );
}
