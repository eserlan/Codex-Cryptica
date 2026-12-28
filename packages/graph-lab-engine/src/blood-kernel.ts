import { STACK_SIZE, kernelSizes, type LayoutKernel } from "./kernel";
import type { LabGraph } from "./lab-graph";

interface BloodExports {
  memory: WebAssembly.Memory;
  __wasm_call_ctors(): void;
  blood_alloc(bytes: number, align: number): number;
  /** Each array is passed as an address and a length. */
  cc_tick(...args: number[]): number;
}

type ArrayType<T> = {
  new (buffer: ArrayBufferLike, offset: number, length: number): T;
  BYTES_PER_ELEMENT: number;
};

/**
 * The layout in `blood/main.blood`, compiled to WebAssembly. `xy` is a view of
 * the module's own memory, so nothing is copied between layout and drawing.
 */
export class BloodKernel implements LayoutKernel {
  readonly xy: Float32Array;
  private readonly wasm: BloodExports;
  private readonly slices: number[] = [];

  /** Every kernel gets its own instance, so dropping it frees its memory. */
  constructor(module: WebAssembly.Module, graph: LabGraph) {
    this.wasm = new WebAssembly.Instance(module, {})
      .exports as unknown as BloodExports;
    this.wasm.__wasm_call_ctors();

    const sizes = kernelSizes(graph);
    // In the order of `tick`'s arguments. Allocating can move the memory, so
    // the views are only made once everything has its place.
    const xy = this.reserve(Float32Array, sizes.xy);
    const velocity = this.reserve(Float32Array, sizes.velocity);
    const degree = this.reserve(Float32Array, graph.degree.length);
    const edges = this.reserve(Uint32Array, graph.edges.length);
    const kids = this.reserve(Uint32Array, sizes.cells * 4);
    const cells = this.reserve(Float64Array, sizes.cells * 4);
    this.reserve(Uint32Array, STACK_SIZE);

    velocity().fill(0);
    kids().fill(0);
    cells().fill(0);
    degree().set(graph.degree);
    edges().set(graph.edges);
    this.xy = xy();
    this.xy.fill(0);
    this.xy.set(graph.start);
  }

  tick(alpha: number, pinned: number): void {
    this.wasm.cc_tick(...this.slices, alpha, pinned);
  }

  private reserve<T>(type: ArrayType<T>, length: number): () => T {
    const size = type.BYTES_PER_ELEMENT;
    const address = this.wasm.blood_alloc(Math.max(1, length) * size, 8);
    this.slices.push(address, length);
    return () => new type(this.wasm.memory.buffer, address, length);
  }
}
