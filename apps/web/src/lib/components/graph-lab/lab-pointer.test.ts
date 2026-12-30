import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LabPointer } from "./lab-pointer";

const event = (x: number, y: number, extra: object = {}) =>
  ({
    pointerId: 1,
    pointerType: "mouse",
    button: 0,
    shiftKey: false,
    ctrlKey: false,
    metaKey: false,
    clientX: x,
    clientY: y,
    currentTarget: null,
    preventDefault: vi.fn(),
    ...extra,
  }) as unknown as PointerEvent & WheelEvent;

function setup() {
  let time = 0;
  const session = {
    pan: vi.fn(),
    zoom: vi.fn(),
    // One node, on the left.
    nodeAt: vi.fn(({ x }: { x: number }) => (x < 50 ? "node" : null)),
    select: vi.fn(),
    drag: vi.fn(),
    drop: vi.fn(),
    hover: vi.fn(),
  };
  const actions = {
    locate: (e: MouseEvent) => ({ x: e.clientX, y: e.clientY }),
    openEntity: vi.fn(),
    openMenu: vi.fn(),
    pressed: vi.fn(),
    hovered: vi.fn(),
  };
  const pointer = new LabPointer(session, actions, () => time);
  const tap = (x: number, extra = {}) => {
    pointer.down(event(x, 0, extra));
    pointer.up(event(x, 0, extra));
  };
  return { session, actions, pointer, tap, wait: (ms: number) => (time += ms) };
}

describe("LabPointer", () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it("selects on a tap, adds with Shift and clears on the background", () => {
    const { session, tap } = setup();
    tap(10);
    tap(10, { shiftKey: true });
    tap(200, { shiftKey: true });
    tap(200);
    expect(session.select.mock.calls).toEqual([
      ["node"],
      ["node", true],
      [null],
    ]);
  });

  it("opens an entity on a quick second tap only", () => {
    const { actions, tap, wait } = setup();
    tap(10);
    wait(1000);
    tap(10);
    expect(actions.openEntity).not.toHaveBeenCalled();
    wait(100);
    tap(10);
    expect(actions.openEntity).toHaveBeenCalledExactlyOnceWith("node");
  });

  it("drags a node, but not for a tiny movement", () => {
    const { session, pointer } = setup();
    pointer.down(event(10, 0));
    pointer.move(event(12, 0));
    expect(session.drag).not.toHaveBeenCalled();
    pointer.move(event(80, 0));
    pointer.up(event(80, 0));
    expect(session.drag).toHaveBeenCalledWith("node", { x: 80, y: 0 });
    expect(session.drop).toHaveBeenCalledOnce();
    expect(session.select).not.toHaveBeenCalled();
  });

  it("lets go without selecting when the browser cancels", () => {
    const { session, pointer } = setup();
    pointer.down(event(10, 0));
    pointer.move(event(80, 0));
    pointer.cancel(event(80, 0));
    expect(session.drop).toHaveBeenCalledOnce();
    expect(session.select).not.toHaveBeenCalled();
  });

  it("pans the background and zooms with two fingers", () => {
    const { session, pointer } = setup();
    const touch = (x: number, pointerId: number) =>
      event(x, 0, { pointerType: "touch", pointerId });
    pointer.down(touch(100, 1));
    pointer.move(touch(120, 1));
    expect(session.pan).toHaveBeenCalledWith(20, 0);
    pointer.down(touch(220, 2));
    pointer.move(touch(320, 2));
    expect(session.zoom).toHaveBeenCalledWith({ x: 220, y: 0 }, 2);
    pointer.up(touch(320, 2));
    pointer.up(touch(120, 1));
    expect(session.select).not.toHaveBeenCalled();
  });

  it("opens the menu on a long press, unless the finger moves", () => {
    const { session, actions, pointer } = setup();
    const touch = { pointerType: "touch" };
    pointer.down(event(10, 0, touch));
    vi.advanceTimersByTime(600);
    pointer.up(event(10, 0, touch));
    expect(actions.openMenu).toHaveBeenCalledOnce();
    expect(session.select).not.toHaveBeenCalled();

    pointer.down(event(10, 0, touch));
    pointer.move(event(90, 0, touch));
    vi.advanceTimersByTime(600);
    expect(actions.openMenu).toHaveBeenCalledOnce();
  });

  it("opens the menu on a right click", () => {
    const { actions, pointer } = setup();
    const click = event(10, 0);
    pointer.contextMenu(click);
    expect(click.preventDefault).toHaveBeenCalled();
    expect(actions.openMenu).toHaveBeenCalledWith({ x: 10, y: 0 });
  });

  it("scrolls to zoom, whatever unit the mouse reports", () => {
    const { session, pointer } = setup();
    pointer.wheel(event(0, 0, { deltaY: 32, deltaMode: 0 }));
    pointer.wheel(event(0, 0, { deltaY: 2, deltaMode: 1 }));
    const [[, pixels], [, lines]] = session.zoom.mock.calls;
    expect(pixels).toBeLessThan(1);
    expect(lines).toBe(pixels);
  });
});
