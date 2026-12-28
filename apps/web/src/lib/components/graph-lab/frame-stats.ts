export interface FrameSummary {
  fps: number;
  /** 95 of 100 frames were at least this quick. */
  slowFrameMs: number;
  /** Layout time per frame. */
  layoutMs: number;
  /** Time the page spent drawing, not counting the graphics card. */
  drawMs: number;
}

const mean = (values: number[]) =>
  values.length ? values.reduce((a, b) => a + b, 0) / values.length : 0;

/** Collects frame timings until they are taken. */
export class FrameStats {
  private intervals: number[] = [];
  private layout: number[] = [];
  private draws: number[] = [];

  add(interval: number, layoutMs: number | null, drawMs: number | null): void {
    this.intervals.push(interval);
    if (layoutMs !== null) this.layout.push(layoutMs);
    if (drawMs !== null) this.draws.push(drawMs);
  }

  take(): FrameSummary {
    const sorted = this.intervals.toSorted((a, b) => a - b);
    const interval = mean(sorted);
    const summary = {
      fps: interval ? 1000 / interval : 0,
      slowFrameMs: sorted[Math.ceil(sorted.length * 0.95) - 1] ?? 0,
      layoutMs: mean(this.layout),
      drawMs: mean(this.draws),
    };
    this.intervals = [];
    this.layout = [];
    this.draws = [];
    return summary;
  }
}
