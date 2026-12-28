import { preloadGraphCore } from "graph-engine";
// Not a dynamic import: only `/graph-lab` loads this file, and it needs it.
import { ThreeGraphRenderer } from "./three-graph-renderer";

const NAME = "three";

function supportsWebgl(): boolean {
  const context = document.createElement("canvas").getContext("webgl2");
  // Browsers only allow a few live contexts, so give this one back now.
  context?.getExtension("WEBGL_lose_context")?.loseContext();
  return context !== null;
}

let registered = false;

/**
 * Makes the Three.js drawing available to Cytoscape and returns its options.
 * Returns nothing where it can't run, so that Cytoscape draws by itself.
 */
export async function loadThreeRenderer(
  supported: () => boolean = supportsWebgl,
): Promise<{ name: string } | undefined> {
  if (!supported()) return undefined;
  const cytoscape = await preloadGraphCore();
  if (!registered) cytoscape("renderer", NAME, ThreeGraphRenderer);
  registered = true;
  return { name: NAME };
}
