import {
  buildLabGraph,
  type LabGraph,
  type LabLink,
  type LabNode,
} from "./lab-graph";

/** Small seeded generator, so a sample is the same every time. */
function seeded(seed: number): () => number {
  let state = seed;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

const COMMUNITY = 40;
/** About as dense as a real vault, which the main graph draws in full. */
const LINKS_PER_NODE = 3;
const LINK_TYPES = ["related", "friendly", "enemy", "neutral", "member_of"];

/** A made-up vault: communities around a hub, with some links between them. */
export function sampleGraph(count: number, types: string[]): LabGraph {
  const random = seeded(count);
  const pick = (from: number, size: number) =>
    from + Math.floor(random() * size);
  const nodes = Array.from({ length: count }, (_, i): LabNode => ({
    id: `sample-${i}`,
    label: `Sample entry ${i + 1}`,
    type: types[pick(0, types.length)] ?? "note",
    isImportant: i % 97 === 0,
    isRevealed: i % 23 === 5,
    isPast: i % 31 === 7,
    status: i % 41 === 9 ? "draft" : "active",
    textureVariant: i % 4,
  }));

  const links: LabLink[] = [];
  const link = (a: number, b: number) =>
    links.push({
      source: nodes[a].id,
      target: nodes[b].id,
      type: LINK_TYPES[links.length % LINK_TYPES.length],
    });
  for (let i = 0; i < count; i++) {
    const hub = i - (i % COMMUNITY);
    if (i !== hub) link(i, hub);
  }
  while (count > 1 && links.length < count * LINKS_PER_NODE) {
    const a = pick(0, count);
    const community = a - (a % COMMUNITY);
    const size = Math.min(COMMUNITY, count - community);
    const b = random() < 0.92 ? pick(community, size) : pick(0, count);
    if (a !== b) link(a, b);
    else if (count < COMMUNITY) link(a, (a + 1) % count);
  }
  return buildLabGraph(nodes, links);
}
