import type { Camera, Size } from "graph-lab-engine";

const MOVE_MS = 1000;
const REST_MS = 500;
const CLOSE_UP = 1;

type Move = (t: number, from: Camera, size: Size) => Camera;

/** A drag out and back across a quarter of the view. */
const drag =
  (zoomOf: (from: Camera) => number): Move =>
  (t, from, size) => {
    const zoom = zoomOf(from);
    const turn = t * Math.PI * 2;
    return {
      x: from.x + (Math.sin(turn) * size.width) / 4 / zoom,
      y: from.y + (Math.sin(turn * 2) * size.height) / 8 / zoom,
      zoom,
    };
  };

const closeUp = ({ zoom }: Camera) => Math.max(CLOSE_UP, zoom);
/** Even steps on the wheel multiply the zoom by the same amount. */
const zoomTo = (from: Camera, share: number): Camera => ({
  ...from,
  zoom: from.zoom * (closeUp(from) / from.zoom) ** share,
});

const MOVES: Move[] = [
  drag(({ zoom }) => zoom),
  (t, from) => zoomTo(from, t),
  drag(closeUp),
  (t, from) => zoomTo(from, 1 - t),
];

export const GESTURES_MS = MOVES.length * (MOVE_MS + REST_MS);
/** Selections to time, each of them followed by clearing it. */
export const SELECTIONS = 3;

/**
 * Where the camera is some time into the test: a drag, a zoom in, a drag up
 * close and a zoom out, with a rest after each. The rests matter, because
 * Cytoscape catches up on its drawing when a gesture ends.
 */
export function gestureAt(
  elapsed: number,
  from: Camera,
  size: Size,
): { camera: Camera; moving: boolean } {
  const last = MOVES.length - 1;
  const step = Math.min(last, Math.floor(elapsed / (MOVE_MS + REST_MS)));
  const within = elapsed - step * (MOVE_MS + REST_MS);
  const moving = within < MOVE_MS;
  return {
    camera: MOVES[step](moving ? within / MOVE_MS : 1, from, size),
    moving,
  };
}

export interface SpeedResult {
  /** While the camera moves. */
  fps: number;
  /** The longest wait between two frames, rests included. */
  longestMs: number;
  /** The typical time from selecting an entry to seeing it. */
  selectMs: number;
}

/** Follows the test frame by frame and works out the result. */
export class SpeedTest {
  private movingMs = 0;
  private movingFrames = 0;
  private longestMs = 0;
  private wasMoving = false;
  private readonly selectTimes: number[] = [];
  private selecting: { startedAt: number; frames: number } | null = null;

  constructor(
    private readonly startedAt: number,
    private readonly from: Camera,
    private readonly size: Size,
    /** Selects the busiest entry, or clears the selection. */
    private readonly select: (on: boolean) => void,
    private readonly now: () => number,
  ) {}

  /** The camera for this frame, or null while selections are timed. */
  step(frameAt: number, interval: number): Camera | null {
    const elapsed = frameAt - this.startedAt;
    if (elapsed >= GESTURES_MS && !this.wasMoving) {
      this.stepSelection();
      return null;
    }
    // The wait before this frame was caused by the frame before it.
    this.longestMs = Math.max(this.longestMs, elapsed > 0 ? interval : 0);
    if (this.wasMoving) {
      this.movingMs += interval;
      this.movingFrames++;
    }
    const { camera, moving } = gestureAt(elapsed, this.from, this.size);
    this.wasMoving = moving && elapsed < GESTURES_MS;
    return camera;
  }

  get result(): SpeedResult | null {
    if (this.selectTimes.length < SELECTIONS * 2) return null;
    const times = [...this.selectTimes].sort((a, b) => a - b);
    return {
      fps: this.movingMs ? (1000 * this.movingFrames) / this.movingMs : 0,
      longestMs: this.longestMs,
      selectMs: times[Math.floor(times.length / 2)],
    };
  }

  /** Both libraries have drawn the change by the second frame after it. */
  private stepSelection(): void {
    if (this.selecting && ++this.selecting.frames < 2) return;
    if (this.selecting)
      this.selectTimes.push(this.now() - this.selecting.startedAt);
    if (this.selectTimes.length === SELECTIONS * 2) return;
    this.selecting = { startedAt: this.now(), frames: 0 };
    this.select(this.selectTimes.length % 2 === 0);
  }
}
