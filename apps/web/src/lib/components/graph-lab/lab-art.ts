import type { LabGraph, LabNode } from "graph-lab-engine";
import type { NodeArt } from "./lab-renderer";

/** Entries' own pictures are read from disk, a few at a time. */
const CONCURRENCY = 12;

/**
 * Finds the picture for every node, most connected first. Stops when the
 * signal aborts; a node whose picture fails simply stays plain.
 */
export async function loadArt(
  graph: LabGraph,
  resolve: (node: LabNode) => Promise<NodeArt | null>,
  show: (node: number, art: NodeArt) => void,
  signal: AbortSignal,
): Promise<void> {
  const load = async (i: number) => {
    if (signal.aborted) return;
    const art = await resolve(graph.nodes[i]).catch(() => null);
    if (art && !signal.aborted) show(i, art);
  };
  const order = [...graph.byDegree];
  const own = order.filter((i) => graph.nodes[i].image).values();
  const work = async () => {
    // The workers share one iterator, so each node is taken once.
    for (const i of own) await load(i);
  };
  await Promise.all([
    // Library pictures share one request, but only when asked for together.
    ...order.filter((i) => !graph.nodes[i].image).map(load),
    ...Array.from({ length: CONCURRENCY }, work),
  ]);
}
