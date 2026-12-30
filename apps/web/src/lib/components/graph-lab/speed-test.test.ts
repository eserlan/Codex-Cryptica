import { describe, expect, it, vi } from "vitest";
import { GESTURES_MS, SELECTIONS, SpeedTest, gestureAt } from "./speed-test";

const from = { x: 10, y: 20, zoom: 0.25 };
const size = { width: 800, height: 600 };

describe("gestureAt", () => {
  it("starts and ends each gesture where the next one begins", () => {
    for (const at of [0, 1200, 5600, GESTURES_MS]) {
      const { camera } = gestureAt(at, from, size);
      expect(camera.x).toBeCloseTo(from.x);
      expect(camera.zoom).toBeCloseTo(from.zoom);
    }
    expect(gestureAt(2600, from, size).camera.zoom).toBeCloseTo(1);
    expect(gestureAt(500, from, size).moving).toBe(true);
    expect(gestureAt(1200, from, size).moving).toBe(false);
  });

  it("does not zoom out to look closer at a small graph", () => {
    const near = { ...from, zoom: 2 };
    expect(gestureAt(2000, near, size).camera.zoom).toBeCloseTo(2);
  });
});

describe("SpeedTest", () => {
  const run = (intervalAt: (elapsed: number) => number) => {
    let time = 0;
    const select = vi.fn();
    const test = new SpeedTest(0, from, size, select, () => time);
    while (!test.result && time < 60_000) {
      const interval = intervalAt(time);
      time += interval;
      test.step(time, interval);
    }
    return { result: test.result!, select };
  };

  it("counts frames only while moving, but pauses at any time", () => {
    // Steady gestures, with one long pause as the first one ends.
    const { result, select } = run((at) =>
      at >= 1100 && at < 1120 ? 200 : 20,
    );
    expect(result).toEqual({ fps: 50, longestMs: 200, selectMs: 40 });
    expect(select.mock.calls.flat()).toEqual(
      Array.from({ length: SELECTIONS * 2 }, (_, i) => i % 2 === 0),
    );
  });

  it("times slow selections", () => {
    const { result } = run((at) => (at > GESTURES_MS + 100 ? 150 : 20));
    expect(result).toMatchObject({ longestMs: 20, selectMs: 300 });
  });
});
