import type { Point } from "graph-lab-engine";
import type { GraphLabSession } from "./graph-lab-session.svelte";

const DRAG_THRESHOLD = 5;
const LONG_PRESS_MS = 500;
const DOUBLE_TAP_MS = 350;

export interface PointerActions {
  /** The place of a pointer event inside the graph. */
  locate(event: MouseEvent): Point;
  openEntity(id: string): void;
  openMenu(at: Point): void;
  /** Any new press, so that open menus can close. */
  pressed(): void;
  /** The mouse is over this node, or over none. */
  hovered(id: string | null, event: PointerEvent | null): void;
}

type Session = Pick<
  GraphLabSession,
  "pan" | "zoom" | "nodeAt" | "select" | "drag" | "drop" | "hover"
>;

interface Press {
  from: Point;
  node: string | null;
  add: boolean;
  dragging: boolean;
}

/** Turns mouse, touch and pen input into actions on the graph. */
export class LabPointer {
  private readonly pointers = new Map<number, Point>();
  private press: Press | null = null;
  private longPress: ReturnType<typeof setTimeout> | undefined;
  private lastTap: { id: string; at: number } | null = null;

  constructor(
    private readonly session: Session,
    private readonly actions: PointerActions,
    private readonly now: () => number = () => performance.now(),
  ) {}

  down = (event: PointerEvent): void => {
    if (event.button !== 0) return;
    (event.currentTarget as Element | null)?.setPointerCapture?.(
      event.pointerId,
    );
    const at = this.actions.locate(event);
    this.pointers.set(event.pointerId, at);
    this.endPress();
    if (this.pointers.size > 1) return;
    this.setHover(null, null);
    this.press = {
      from: at,
      node: this.session.nodeAt(at),
      add: event.shiftKey || event.ctrlKey || event.metaKey,
      dragging: false,
    };
    if (event.pointerType !== "mouse") {
      this.longPress = setTimeout(() => {
        this.endPress();
        this.actions.openMenu(at);
      }, LONG_PRESS_MS);
    }
  };

  move = (event: PointerEvent): void => {
    const at = this.actions.locate(event);
    const before = this.pointers.get(event.pointerId);
    if (!before) {
      if (event.pointerType === "mouse")
        this.setHover(this.session.nodeAt(at), event);
      return;
    }
    if (this.pointers.size > 1) {
      this.pinch(event.pointerId, before, at);
      return;
    }
    const { press } = this;
    if (!press) return;
    if (!press.dragging) {
      const moved = Math.hypot(at.x - press.from.x, at.y - press.from.y);
      if (moved < DRAG_THRESHOLD) return;
      clearTimeout(this.longPress);
      press.dragging = true;
    }
    this.pointers.set(event.pointerId, at);
    if (press.node) this.session.drag(press.node, at);
    else this.session.pan(at.x - before.x, at.y - before.y);
  };

  up = (event: PointerEvent): void => {
    if (!this.pointers.delete(event.pointerId)) return;
    const { press } = this;
    this.endPress();
    if (!press || press.dragging) return;
    this.actions.pressed();
    this.tap(press);
  };

  cancel = (event: PointerEvent): void => {
    this.pointers.delete(event.pointerId);
    this.endPress();
  };

  leave = (): void => this.setHover(null, null);

  wheel = (event: WheelEvent): void => {
    event.preventDefault();
    // Some mice report lines instead of pixels.
    const distance = event.deltaY * (event.deltaMode === 1 ? 16 : 1);
    const factor = Math.exp(-Math.max(-200, Math.min(200, distance)) * 0.002);
    this.session.zoom(this.actions.locate(event), factor);
  };

  contextMenu = (event: MouseEvent): void => {
    event.preventDefault();
    // Touch opens the menu from the long press above.
    if ((event as PointerEvent).pointerType === "touch") return;
    this.actions.openMenu(this.actions.locate(event));
  };

  destroy(): void {
    this.pointers.clear();
    this.endPress();
  }

  private tap({ node, add }: Press): void {
    if (add) {
      this.lastTap = null;
      if (node) this.session.select(node, true);
      return;
    }
    const at = this.now();
    const { lastTap } = this;
    this.lastTap = node ? { id: node, at } : null;
    if (node && lastTap?.id === node && at - lastTap.at < DOUBLE_TAP_MS) {
      this.lastTap = null;
      this.actions.openEntity(node);
      return;
    }
    this.session.select(node);
  }

  private pinch(id: number, before: Point, at: Point): void {
    const other = [...this.pointers].find(([key]) => key !== id)![1];
    const gap = (point: Point) =>
      Math.max(1, Math.hypot(point.x - other.x, point.y - other.y));
    const middle = { x: (at.x + other.x) / 2, y: (at.y + other.y) / 2 };
    this.pointers.set(id, at);
    this.session.pan((at.x - before.x) / 2, (at.y - before.y) / 2);
    this.session.zoom(middle, gap(at) / gap(before));
  }

  private setHover(id: string | null, event: PointerEvent | null): void {
    this.session.hover(id);
    this.actions.hovered(id, event);
  }

  private endPress(): void {
    clearTimeout(this.longPress);
    if (this.press?.dragging && this.press.node) this.session.drop();
    this.press = null;
  }
}
