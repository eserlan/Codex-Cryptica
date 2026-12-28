import {
  BufferAttribute,
  CustomBlending,
  DoubleSide,
  DynamicDrawUsage,
  GLSL3,
  InstancedBufferGeometry,
  InstancedInterleavedBuffer,
  InterleavedBufferAttribute,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  RawShaderMaterial,
  Scene,
  Vector2,
  WebGLRenderer,
  type IUniform,
  type Texture,
} from "three";
import {
  ARROW_FRAGMENT,
  NODE_FRAGMENT,
  PLACED_NODE_VERTEX,
} from "../graph-lab/three-shaders";
import { ARROW_NUMBERS, LINE_NUMBERS, NODE_NUMBERS } from "./element-look";
import { LINE_FRAGMENT, LINE_VERTEX, TIP_VERTEX } from "./graph-shaders";

/** Pieces each curve is made of. */
const CURVE_PIECES = 24;

/** A strip along x from 0 to 1 and across y from -1 to 1. */
function strip(pieces: number) {
  const corners: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= pieces; i++) {
    corners.push(i / pieces, -1, 0, i / pieces, 1, 0);
    const at = i * 2;
    if (i < pieces) index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
  }
  return { corners, index };
}

const SQUARE = {
  corners: [-1, -1, 0, -1, 1, 0, 1, -1, 0, 1, 1, 0],
  index: [0, 1, 2, 2, 1, 3],
};
/** Cytoscape's own triangle, with the tip at the origin. */
const TRIANGLE = {
  corners: [-0.15, -0.3, 0, 0, 0, 0, 0.15, -0.3, 0],
  index: [0, 1, 2],
};

type Shape = typeof SQUARE;
/** The size of each value, by its name in the shader. */
type Layout = Record<string, number>;

/** Many copies of one shape, whose numbers are replaced as a whole. */
class Copies {
  readonly mesh: Mesh<InstancedBufferGeometry, RawShaderMaterial>;
  private capacity = 0;
  private buffer: InstancedInterleavedBuffer | undefined;

  constructor(
    private shape: Shape,
    private readonly layout: Layout,
    /** Numbers per copy. */
    private readonly stride: number,
    material: RawShaderMaterial,
  ) {
    this.mesh = new Mesh(new InstancedBufferGeometry(), material);
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
  }

  reshape(shape: Shape): void {
    if (shape === this.shape) return;
    this.shape = shape;
    this.capacity = 0;
  }

  /** Room for this many copies; fill it, then call `show`. */
  room(count: number): Float32Array {
    if (!this.buffer || count > this.capacity) this.rebuild(count);
    return this.buffer!.array as Float32Array;
  }

  show(count: number): void {
    this.mesh.geometry.instanceCount = count;
    this.mesh.visible = count > 0;
    if (!this.buffer) return;
    this.buffer.clearUpdateRanges();
    this.buffer.addUpdateRange(0, count * this.stride);
    this.buffer.needsUpdate = true;
  }

  destroy(): void {
    this.mesh.geometry.dispose();
    this.mesh.material.dispose();
  }

  private rebuild(count: number): void {
    this.mesh.geometry.dispose();
    // Some spare room, so that adding entries one by one stays cheap.
    this.capacity = Math.ceil(count * 1.5) + 16;
    const buffer = new InstancedInterleavedBuffer(
      new Float32Array(this.capacity * this.stride),
      this.stride,
    );
    buffer.setUsage(DynamicDrawUsage);
    const geometry = new InstancedBufferGeometry();
    const corners = new Float32Array(this.shape.corners);
    geometry.setAttribute("position", new BufferAttribute(corners, 3));
    geometry.setIndex(this.shape.index);
    let at = 0;
    for (const [name, size] of Object.entries(this.layout)) {
      geometry.setAttribute(
        name,
        new InterleavedBufferAttribute(buffer, size, at),
      );
      at += size;
    }
    this.buffer = buffer;
    this.mesh.geometry = geometry;
  }
}

export interface View {
  zoom: number;
  pan: { x: number; y: number };
}

const CURVED = strip(CURVE_PIECES);
const STRAIGHT = strip(1);

/** Lines, then arrows, then nodes: each a single drawing call. */
export class GraphScene {
  readonly canvas: HTMLCanvasElement;
  readonly lines: Copies;
  readonly arrows: Copies;
  readonly nodes: Copies;
  /** How many pictures the device can hold in one texture. */
  readonly mostPictures: number;
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  /** Unused by the shaders, which place everything themselves. */
  private readonly camera = new OrthographicCamera();
  private readonly uniforms: Record<string, IUniform>;

  constructor(pictures: Texture | null = null) {
    this.renderer = new WebGLRenderer({ antialias: false, alpha: true });
    this.canvas = this.renderer.domElement;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.mostPictures = gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS);
    this.uniforms = {
      centre: { value: new Vector2() },
      viewport: { value: new Vector2(1, 1) },
      zoom: { value: 1 },
      shield: { value: false },
      textured: { value: true },
      ownArt: { value: 0 },
      art: { value: pictures },
      closeArt: { value: pictures },
    };
    this.lines = this.add(
      CURVED,
      { curve: 4, finish: 2, paint: 4, stroke: 4, dash: 4, under: 4 },
      LINE_NUMBERS,
      LINE_VERTEX,
      LINE_FRAGMENT,
    );
    this.arrows = this.add(
      TRIANGLE,
      { tip: 4, paint: 4 },
      ARROW_NUMBERS,
      TIP_VERTEX,
      ARROW_FRAGMENT,
    );
    this.nodes = this.add(
      SQUARE,
      { spot: 2, fill: 4, border: 4, glow: 4, measures: 4, kinds: 3 },
      NODE_NUMBERS,
      PLACED_NODE_VERTEX,
      NODE_FRAGMENT,
    );
  }

  /** Whether nodes are shields, and whether any line needs to bend. */
  setShapes(shield: boolean, bent: boolean): void {
    this.uniforms.shield.value = shield;
    this.lines.reshape(bent ? CURVED : STRAIGHT);
  }

  setPictures(pictures: Texture, closeUps: Texture): void {
    this.uniforms.art.value = pictures;
    this.uniforms.closeArt.value = closeUps;
  }

  resize(width: number, height: number, ratio: number): void {
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(width, height, false);
    this.uniforms.viewport.value.set(width, height);
  }

  render({ zoom, pan }: View): void {
    const { viewport, centre } = this.uniforms;
    centre.value.set(
      (viewport.value.x / 2 - pan.x) / zoom,
      (viewport.value.y / 2 - pan.y) / zoom,
    );
    this.uniforms.zoom.value = zoom;
    this.renderer.render(this.scene, this.camera);
  }

  destroy(): void {
    for (const copies of [this.lines, this.arrows, this.nodes])
      copies.destroy();
    this.renderer.dispose();
    // Browsers only allow a few live contexts, so give this one back now.
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }

  /** Later ones are drawn over earlier ones. */
  private add(
    shape: Shape,
    layout: Layout,
    stride: number,
    vertexShader: string,
    fragmentShader: string,
  ): Copies {
    const material = new RawShaderMaterial({
      glslVersion: GLSL3,
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      side: DoubleSide,
      // The shaders already multiply colours by their opacity.
      blending: CustomBlending,
      blendSrc: OneFactor,
      blendDst: OneMinusSrcAlphaFactor,
      depthTest: false,
      depthWrite: false,
    });
    const copies = new Copies(shape, layout, stride, material);
    copies.mesh.renderOrder = this.scene.children.length;
    this.scene.add(copies.mesh);
    return copies;
  }
}
