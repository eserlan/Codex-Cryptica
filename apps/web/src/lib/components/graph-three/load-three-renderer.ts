import { preloadGraphCore } from "graph-engine";
// Not a dynamic import: the graph can't show without it, and it already loads
// apart from the rest of the app.
import { ThreeGraphRenderer } from "./three-graph-renderer";

const NAME = "three";

/**
 * Without a graphics card, browsers may imitate one. That is slower than
 * Cytoscape's own drawing, so it only counts when `anyDevice` is set.
 */
function supportsWebgl(anyDevice: boolean): boolean {
  const context = document
    .createElement("canvas")
    .getContext("webgl2", { failIfMajorPerformanceCaveat: !anyDevice });
  // Browsers only allow a few live contexts, so give this one back now.
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return context !== null;
}

let registered = false;

/**
 * Makes the Three.js drawing available to Cytoscape and returns its options.
 * Returns nothing where it can't run, so that Cytoscape draws by itself.
 */
export async function loadThreeRenderer({
  anyDevice = false,
  supported = supportsWebgl,
}: {
  anyDevice?: boolean;
  supported?: (anyDevice: boolean) => boolean;
} = {}): Promise<{ name: string } | undefined> {
  if (!supported(anyDevice)) return undefined;
  const cytoscape = await preloadGraphCore();
  if (!registered) cytoscape("renderer", NAME, ThreeGraphRenderer);
  registered = true;
  return { name: NAME };
}
