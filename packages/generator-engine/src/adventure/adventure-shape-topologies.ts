/**
 * Link layouts for the shape menu (#6119). Each builder returns the links of
 * one shape for `n` places: place 0 is the entry, place n - 1 the objective,
 * and every link is written lower index first. Costs and locks' keys are
 * added by `buildSkeleton`. A way round a lock is marked long, so the locked way
 * is always the quicker one and its key is worth finding.
 *
 *   loop            ring of two-way links round every place
 *   hub-and-spokes  two-way hub ↔ spokes, locked hub → objective, a back alley
 *   heist           locked front way (entry → gate → objective), long back way,
 *                   a two-way twist joining the back way to the gate; from five
 *                   places, a two-way side trip off the entry to case the job
 *   clue-web        two-way clique between the middle places, entry and
 *                   objective each tie into two of them (three from five places)
 *   race            direct fast link beside a long chain, all one-way
 *   siege           parallel one-way approaches, entry → each → objective, and
 *                   from four places a direct assault from the entry
 *   funnel          wide start, merge, narrow locked last approach, one bypass
 *   layered-descent one-way levels with shafts that skip one, lock near the bottom
 *
 * At three places the links are a triangle, so race and siege, and funnel and
 * layered descent, are the same links (see SHAPE_RULES).
 */

export interface LinkSpec {
  from: number;
  to: number;
  twoWay?: true;
  /** Locked until the shape's key clue is found. */
  locked?: true;
  /** A long way round, or a way past a lock: never as quick as a route without one. */
  long?: true;
}

type Flags = Omit<LinkSpec, "from" | "to">;
const link = (from: number, to: number, flags: Flags = {}): LinkSpec => ({
  from,
  to,
  ...flags,
});
const range = (from: number, to: number) =>
  Array.from({ length: Math.max(0, to - from + 1) }, (_, i) => from + i);

export const loop = (n: number): LinkSpec[] => [
  ...range(0, n - 2).map((i) => link(i, i + 1, { twoWay: true, long: true })),
  link(0, n - 1, { twoWay: true }),
];

export const hubAndSpokes = (n: number): LinkSpec[] =>
  n === 3
    ? [
        link(0, 1, { twoWay: true }),
        link(1, 2, { locked: true }),
        link(0, 2, { long: true }),
      ]
    : [
        link(0, 1, { twoWay: true }),
        ...range(2, n - 2).map((i) => link(1, i, { twoWay: true })),
        link(1, n - 1, { locked: true }),
        link(0, n - 2),
        link(n - 2, n - 1, { long: true }),
      ];

export const heist = (n: number): LinkSpec[] => {
  if (n === 3) {
    return [
      link(0, 1, { locked: true }),
      link(1, 2),
      link(0, 2, { twoWay: true, long: true }),
    ];
  }
  // From five places, place 2 is a side trip off the entry (#6147) and the
  // back way starts at place 3.
  const back = n >= 5 ? 3 : 2;
  return [
    link(0, 1, { locked: true }),
    link(1, n - 1),
    link(0, back, { long: true }),
    ...range(back, n - 3).map((i) => link(i, i + 1, { long: true })),
    link(n - 2, n - 1, { long: true }),
    link(1, n - 2, { twoWay: true }),
    ...(n >= 5 ? [link(0, 2, { twoWay: true })] : []),
  ];
};

export const clueWeb = (n: number): LinkSpec[] =>
  n === 3
    ? [link(0, 1, { twoWay: true }), link(1, 2, { twoWay: true }), link(0, 2)]
    : [
        link(0, 1),
        link(0, 2),
        // From five places the entry and objective each tie into three (#6147).
        ...(n >= 5 ? [link(0, 3)] : []),
        ...range(1, n - 3).flatMap((i) =>
          range(i + 1, n - 2).map((j) => link(i, j, { twoWay: true })),
        ),
        ...(n >= 5 ? [link(n - 4, n - 1)] : []),
        link(n - 3, n - 1),
        link(n - 2, n - 1),
      ];

export const race = (n: number): LinkSpec[] => [
  link(0, n - 1),
  ...range(0, n - 2).map((i) => link(i, i + 1, { long: true })),
];

export const siege = (n: number): LinkSpec[] =>
  n === 3
    ? [link(0, 1), link(1, 2), link(0, 2)]
    : [
        ...range(1, n - 2).flatMap((i) => [link(0, i), link(i, n - 1)]),
        // A direct assault beside the approaches (#6147).
        link(0, n - 1, { long: true }),
      ];

export const funnel = (n: number): LinkSpec[] => {
  if (n === 3) {
    return [
      link(0, 1),
      link(1, 2, { locked: true }),
      link(0, 2, { long: true }),
    ];
  }
  const wide = [link(0, 1), link(0, 2)];
  if (n === 4) {
    return [...wide, link(1, 3, { long: true }), link(2, 3, { locked: true })];
  }
  return [
    ...wide,
    link(1, 3),
    link(2, 3),
    ...range(3, n - 3).map((i) => link(i, i + 1)),
    link(n - 2, n - 1, { locked: true }),
    link(1, n - 1, { long: true }),
  ];
};

export const layered = (n: number): LinkSpec[] => {
  const links = range(0, n - 2).flatMap((i) => [
    link(i, i + 1),
    ...(i + 2 < n ? [link(i, i + 2)] : []),
  ]);
  const [above, below] = n === 3 ? [1, 2] : [n - 3, n - 2];
  return links.map((l) => {
    if (l.from === above && l.to === below) return { ...l, locked: true };
    // A shaft past the locked level is the slow way down.
    return l.from <= above! && l.to >= below! ? { ...l, long: true } : l;
  });
};
