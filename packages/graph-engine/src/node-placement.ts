type Position = { x: number; y: number };

/** Room kept between the middles of two nodes placed next to each other. */
export const PLACEMENT_SPACING = 110;
const GOLDEN_ANGLE = Math.PI * (3 - Math.sqrt(5));

/**
 * Entries that share a spot exactly with an earlier one. No layout or drag
 * leaves two in the same place, so these were stacked by accident: only the top
 * one can be seen, and the lines between them have no length.
 */
export function findStacked(positions: Map<string, Position>): string[] {
  const taken = new Set<string>();
  const stacked: string[] = [];
  for (const [id, { x, y }] of positions) {
    const spot = `${x},${y}`;
    if (taken.has(spot)) stacked.push(id);
    else taken.add(spot);
  }
  return stacked;
}

/** Remembers which spots are taken, so that a free one is found quickly. */
class TakenSpots {
  private readonly cells = new Map<string, Position[]>();

  add(spot: Position) {
    const key = this.key(this.cell(spot.x), this.cell(spot.y));
    const cell = this.cells.get(key);
    if (cell) cell.push(spot);
    else this.cells.set(key, [spot]);
  }

  /** The nearest free spot, looking outwards in a spiral. */
  freeNear(around: Position): Position {
    for (let i = 0; ; i++) {
      const distance = PLACEMENT_SPACING * Math.sqrt(i);
      const spot = {
        x: around.x + Math.cos(i * GOLDEN_ANGLE) * distance,
        y: around.y + Math.sin(i * GOLDEN_ANGLE) * distance,
      };
      if (this.isFree(spot)) return spot;
    }
  }

  private isFree({ x, y }: Position): boolean {
    const column = this.cell(x);
    const row = this.cell(y);
    for (let i = column - 1; i <= column + 1; i++)
      for (let j = row - 1; j <= row + 1; j++)
        for (const spot of this.cells.get(this.key(i, j)) ?? [])
          if (Math.hypot(spot.x - x, spot.y - y) < PLACEMENT_SPACING)
            return false;
    return true;
  }

  private cell(value: number) {
    return Math.floor(value / PLACEMENT_SPACING);
  }

  private key(column: number, row: number) {
    return `${column},${row}`;
  }
}

function middleOf(positions: Position[]): Position {
  const sum = { x: 0, y: 0 };
  for (const { x, y } of positions) {
    sum.x += x;
    sum.y += y;
  }
  return { x: sum.x / positions.length, y: sum.y / positions.length };
}

/**
 * Gives each new entry a free spot of its own: beside the entries it is linked
 * to, or near the middle of the graph when it has no links yet. Entries linked
 * to one another through other new entries end up together.
 */
export function placeNewNodes(
  placed: Map<string, Position>,
  newIds: string[],
  neighboursOf: (id: string) => string[],
): Map<string, Position> {
  const result = new Map<string, Position>();
  if (placed.size === 0) return result;

  const known = new Map(placed);
  const spots = new TakenSpots();
  for (const position of placed.values()) spots.add(position);
  const middle = middleOf([...placed.values()]);

  const waiting = new Set(newIds);
  const place = (id: string) => {
    waiting.delete(id);
    const neighbours = neighboursOf(id);
    const near = neighbours.flatMap((other) => known.get(other) ?? []);
    const spot = spots.freeNear(near.length > 0 ? middleOf(near) : middle);
    spots.add(spot);
    known.set(id, spot);
    result.set(id, spot);
    return neighbours.filter((other) => waiting.has(other));
  };

  const linked = newIds.filter((id) =>
    neighboursOf(id).some((other) => placed.has(other)),
  );
  // The list grows while it is read, so links are followed outwards.
  const follow = (queue: string[]) => {
    for (const id of queue) if (waiting.has(id)) queue.push(...place(id));
  };
  follow(linked);
  for (const id of newIds) follow([id]);
  return result;
}

/** Moves stacked entries to the nearest free spots; the first of each stays. */
export function spreadStacked(
  positions: Map<string, Position>,
): Map<string, Position> {
  const result = new Map<string, Position>();
  const stacked = findStacked(positions);
  if (stacked.length === 0) return result;
  const spots = new TakenSpots();
  for (const position of positions.values()) spots.add(position);
  for (const id of stacked) {
    const spot = spots.freeNear(positions.get(id)!);
    spots.add(spot);
    result.set(id, spot);
  }
  return result;
}
