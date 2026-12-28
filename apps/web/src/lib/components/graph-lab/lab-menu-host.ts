import type { Core } from "cytoscape";
import type { LabLink, Point } from "graph-lab-engine";

type Handler = (event: any) => void;
type Listener = { event: string; kind: "node" | "edge" | "any"; run: Handler };

/**
 * The small part of Cytoscape that the graph's context menu listens to, so the
 * lab can show that same menu without a Cytoscape graph behind it. The menu
 * calls these methods through its Cytoscape type, so they look unused.
 */
export class LabMenuHost {
  private listeners: Listener[] = [];
  private readonly notes = new Map<string, unknown>();

  constructor(private readonly selectedIds: () => string[]) {}

  /** For components that expect a Cytoscape instance. */
  get core(): Core {
    return this as unknown as Core;
  }

  openNode(id: string, renderedPosition: Point): void {
    const target = {
      id: () => id,
      selected: () => this.selectedIds().includes(id),
    };
    this.emit("cxttap", "node", { target, renderedPosition });
  }

  openEdge(link: LabLink, renderedPosition: Point): void {
    const data = () => ({ ...link, connectionType: link.type });
    this.emit("cxttap", "edge", { target: { data }, renderedPosition });
  }

  openBackground(renderedPosition: Point): void {
    this.emit("cxttap", "any", { target: this, renderedPosition });
  }

  /** A press anywhere on the graph, which closes the menu. */
  press(): void {
    this.emit("tap", "any", { target: this });
  }

  // fallow-ignore-next-line unused-class-member
  on(events: string, second: string | Handler, third?: Handler): void {
    const run = typeof second === "function" ? second : third!;
    const kind = typeof second === "string" ? (second as "node") : "any";
    for (const event of events.split(" "))
      this.listeners.push({ event, kind, run });
  }

  // fallow-ignore-next-line unused-class-member
  off(events: string, second: string | Handler, third?: Handler): void {
    const run = typeof second === "function" ? second : third;
    this.listeners = this.listeners.filter(
      (entry) => entry.run !== run || !events.split(" ").includes(entry.event),
    );
  }

  // fallow-ignore-next-line unused-class-member
  scratch(key: string, value?: unknown): unknown {
    if (value !== undefined) this.notes.set(key, value);
    return this.notes.get(key);
  }

  /** The menu only ever asks for the selected nodes. */
  // fallow-ignore-next-line unused-class-member
  $(_selector: string) {
    return this.selectedIds().map((id) => ({ id: () => id }));
  }

  // fallow-ignore-next-line unused-class-member
  getElementById(_id: string) {
    return [];
  }

  // fallow-ignore-next-line unused-class-member
  destroyed(): boolean {
    return false;
  }

  private emit(type: string, kind: Listener["kind"], event: object): void {
    for (const entry of [...this.listeners]) {
      if (entry.event === type && entry.kind === kind)
        entry.run({ type, ...event });
    }
  }
}
