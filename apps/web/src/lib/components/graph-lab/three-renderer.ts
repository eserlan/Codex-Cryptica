import {
  BufferAttribute,
  CustomBlending,
  DataTexture,
  FloatType,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  DoubleSide,
  Mesh,
  OneFactor,
  OneMinusSrcAlphaFactor,
  OrthographicCamera,
  RGFormat,
  RawShaderMaterial,
  Scene,
  Vector2,
  Vector3,
  Vector4,
  WebGLRenderer,
  type IUniform,
} from "three";
import {
  TEXTURE_WIDTH,
  focusOn,
  type Camera,
  type Focus,
  type LabGraph,
  type Size,
} from "graph-lab-engine";
import { ArtTexture } from "./art-texture";
import { LabelLayer } from "./label-layer";
import type { LabRenderer, NodeArt, RendererOptions } from "./lab-renderer";
import type { GraphLook } from "./look";
import { EdgeBuffers, NodeBuffers, toRgb } from "./look-buffers";
import {
  ARROW_FRAGMENT,
  ARROW_VERTEX,
  EDGE_FRAGMENT,
  EDGE_VERTEX,
  NODE_FRAGMENT,
  NODE_VERTEX,
} from "./three-shaders";

const MAX_PIXEL_RATIO = 2;
/** Below these zooms the main graph draws simpler lines, and no texture. */
const DETAILED_ZOOM = 0.5;
const TEXTURED_ZOOM = 0.2;
/** Pieces each connection is made of, so that it can curve. */
const CURVE_PIECES = 8;
const CURVED = { start: 0, count: CURVE_PIECES * 6 };
const STRAIGHT = { start: CURVE_PIECES * 6, count: 6 };

/** A position per node, in the layout the shaders look nodes up in. */
function positionTexture(xy: Float32Array) {
  const texture = new DataTexture(
    xy as Float32Array<ArrayBuffer>,
    TEXTURE_WIDTH,
    xy.length / 2 / TEXTURE_WIDTH,
    RGFormat,
    FloatType,
  );
  // Without this, a graph that starts out still is never uploaded.
  texture.needsUpdate = true;
  return texture;
}

/**
 * A strip along x from 0 to 1 and across y from -1 to 1, followed by the same
 * strip in a single piece for lines that are straight.
 */
function strip(pieces: number) {
  const corners: number[] = [];
  const index: number[] = [];
  for (let i = 0; i <= pieces; i++) {
    corners.push(i / pieces, -1, 0, i / pieces, 1, 0);
    const at = i * 2;
    if (i < pieces) index.push(at, at + 1, at + 2, at + 2, at + 1, at + 3);
  }
  const end = pieces * 2;
  index.push(0, 1, end, end, 1, end + 1);
  return { corners, index };
}

const SQUARE = {
  corners: [-1, -1, 0, -1, 1, 0, 1, -1, 0, 1, 1, 0],
  index: [0, 1, 2, 2, 1, 3],
};
/** The tip at the origin and the back along x, as large as Cytoscape's. */
const ARROW = {
  corners: [0, 0, 0, 0.3, -0.15, 0, 0.3, 0.15, 0],
  index: [0, 1, 2],
};

type Shape = typeof SQUARE;

function instances(
  { corners, index }: Shape,
  count: number,
  attributes: Record<string, InstancedBufferAttribute>,
): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(corners), 3),
  );
  geometry.setIndex(index);
  for (const [name, attribute] of Object.entries(attributes))
    geometry.setAttribute(name, attribute);
  geometry.instanceCount = count;
  return geometry;
}

const perItem = (values: Float32Array | Uint32Array, size: number) =>
  new InstancedBufferAttribute(values, size);

/** Cytoscape's own rule for how large an arrow is. */
const arrowSize = (width: number, scale: number) =>
  Math.max((width * 13.37) ** 0.9, 29) * scale;

function lookUniforms(look: GraphLook): Record<string, IUniform> {
  const [line = 0, gap = 0, line2 = 0, gap2 = 0] = look.dash;
  return {
    shield: { value: look.shield },
    background: { value: new Vector3(...toRgb(look.background)) },
    width: { value: look.edgeWidth },
    halo: { value: look.edgeHalo },
    dash: { value: new Vector4(line, gap, line2, gap2) },
    dashOffset: { value: look.dashOffset },
    roundDash: { value: look.roundDash },
    arrowSize: { value: arrowSize(look.edgeWidth, look.arrowScale) },
    arrowGap: { value: look.edgeWidth * look.arrowScale * 2 },
  };
}

/** Draws all edges in one call, their arrows in another, then all nodes. */
export class ThreeRenderer implements LabRenderer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  /** Unused by the shaders, which place everything themselves. */
  private readonly camera = new OrthographicCamera();
  private readonly graph: LabGraph;
  private readonly xy: Float32Array;
  private readonly positions: DataTexture;
  /** Each node's radius with its border included. */
  private readonly reaches: Float32Array;
  private readonly art: ArtTexture;
  private readonly labels: LabelLayer;
  private readonly nodes: NodeBuffers;
  private readonly edges: EdgeBuffers;
  private readonly nodeAttributes: Record<string, InstancedBufferAttribute>;
  private readonly edgeAttributes: Record<string, InstancedBufferAttribute>;
  private readonly meshes: Mesh<InstancedBufferGeometry, RawShaderMaterial>[] =
    [];
  private readonly uniforms: Record<string, IUniform>;
  /** The picture on each node, by node index. */
  private readonly layers: Float32Array;
  private readonly ownArt: number;
  private focus: Focus;
  private nodesChanged = true;
  private edgesChanged = true;
  private destroyed = false;

  constructor(
    { host, graph, xy, size }: RendererOptions,
    private readonly look: GraphLook,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.renderer = new WebGLRenderer({ antialias: false, alpha: true });
    this.graph = graph;
    this.xy = xy;
    this.focus = focusOn(graph, new Set());
    this.nodes = new NodeBuffers(graph, look);
    this.edges = new EdgeBuffers(graph, look);
    this.layers = new Float32Array(graph.nodes.length).fill(-1);
    const textures = this.themeTextures();
    this.ownArt = textures.size;
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    this.art = new ArtTexture(
      graph.nodes.length + this.ownArt,
      look.shield ? { size: 0.64, top: 0.44 } : { size: 0.72, top: 0.5 },
      undefined,
      gl.getParameter(gl.MAX_ARRAY_TEXTURE_LAYERS),
    );
    for (const [url, nodes] of textures)
      this.showArt(nodes, { url, silhouette: false });
    this.labels = new LabelLayer(graph, xy, look);

    this.positions = positionTexture(xy);
    this.reaches = new Float32Array(graph.nodes.length);
    this.uniforms = {
      ...lookUniforms(look),
      positions: { value: this.positions },
      centre: { value: new Vector2() },
      viewport: { value: new Vector2() },
      zoom: { value: 1 },
      simple: { value: false },
      textured: { value: true },
      art: { value: this.art.texture },
      // Unused here, but every sampler needs a texture.
      closeArt: { value: this.art.texture },
      ownArt: { value: this.ownArt },
    };

    const { nodes, edges } = this;
    this.edgeAttributes = {
      curve: perItem(edges.curve, 4),
      finish: perItem(edges.finish, 2),
      paint: perItem(edges.paint, 4),
    };
    this.nodeAttributes = {
      node: perItem(nodes.node, 1),
      fill: perItem(nodes.fill, 4),
      border: perItem(nodes.border, 4),
      glow: perItem(nodes.glow, 4),
      measures: perItem(nodes.measures, 4),
      kinds: perItem(nodes.kinds, 3),
    };
    const links = graph.links.length;
    this.addLayer(
      instances(strip(CURVE_PIECES), links, this.edgeAttributes),
      EDGE_VERTEX,
      EDGE_FRAGMENT,
    );
    this.addLayer(
      instances(ARROW, links, this.edgeAttributes),
      ARROW_VERTEX,
      ARROW_FRAGMENT,
    );
    this.addLayer(
      instances(SQUARE, graph.nodes.length, this.nodeAttributes),
      NODE_VERTEX,
      NODE_FRAGMENT,
    );
    this.setFocus(this.focus);
    for (const canvas of [this.renderer.domElement, this.labels.canvas]) {
      canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
      host.append(canvas);
    }
    this.resize(size);
  }

  draw(camera: Camera, moved: boolean): void {
    if (this.nodesChanged) this.updateNodes();
    if (moved) this.positions.needsUpdate = true;
    if (moved || this.edgesChanged) this.placeEdges();
    const { centre, zoom, simple, textured } = this.uniforms;
    centre.value.set(camera.x, camera.y);
    zoom.value = camera.zoom;
    simple.value = camera.zoom < DETAILED_ZOOM;
    const [lines, arrows] = this.meshes;
    arrows.visible = !simple.value;
    const pieces = simple.value ? STRAIGHT : CURVED;
    lines.geometry.setDrawRange(pieces.start, pieces.count);
    textured.value = camera.zoom >= TEXTURED_ZOOM;
    this.art.upload(this.now());
    this.renderer.render(this.scene, this.camera);
    this.labels.draw(camera, this.focus, this.nodes.looks);
  }

  resize(size: Size): void {
    const ratio = Math.min(MAX_PIXEL_RATIO, window.devicePixelRatio || 1);
    this.renderer.setPixelRatio(ratio);
    this.renderer.setSize(size.width, size.height, false);
    this.uniforms.viewport.value.set(size.width, size.height);
    this.labels.resize(size, ratio);
  }

  setFocus(focus: Focus): void {
    this.focus = focus;
    this.nodesChanged = true;
    this.edgesChanged = true;
    this.edges.update(focus);
    this.edgeAttributes.paint.needsUpdate = true;
  }

  setArt(node: number, art: NodeArt): void {
    this.showArt([node], art);
  }

  destroy(): void {
    this.destroyed = true;
    for (const { geometry, material } of this.meshes) {
      geometry.dispose();
      material.dispose();
    }
    this.positions.dispose();
    this.art.texture.dispose();
    this.renderer.dispose();
    // Browsers only allow a few live contexts, so give this one back now.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.labels.canvas.remove();
  }

  /** The theme's texture files, with the nodes that start out showing each. */
  private themeTextures(): Map<string, number[]> {
    const textures = new Map<string, number[]>();
    this.graph.nodes.forEach(({ textureVariant = 0 }, i) => {
      const url = this.look.texture(textureVariant);
      if (!url) return;
      const nodes = textures.get(url);
      if (nodes) nodes.push(i);
      else textures.set(url, [i]);
    });
    return textures;
  }

  private showArt(nodes: number[], art: NodeArt): void {
    void this.art
      .layerFor(art)
      .then((layer) => {
        if (this.destroyed || layer < 0) return;
        for (const node of nodes) {
          // A texture that loads late must not replace a node's own picture.
          if (layer >= this.layers[node]) this.layers[node] = layer;
        }
        this.nodesChanged = true;
      })
      // The nodes keep their plain colour when a picture cannot be read.
      .catch(() => {});
  }

  private updateNodes(): void {
    this.nodesChanged = false;
    this.nodes.update(this.focus, this.layers, this.ownArt);
    refresh(this.nodeAttributes);
    this.nodes.looks.forEach(({ borderWidth }, i) => {
      this.reaches[i] = this.graph.radius[i] + borderWidth / 2;
    });
    this.edgesChanged = true;
  }

  private placeEdges(): void {
    this.edgesChanged = false;
    this.edges.place(this.xy, this.reaches);
    this.edgeAttributes.curve.needsUpdate = true;
    this.edgeAttributes.finish.needsUpdate = true;
  }

  /** Later layers are drawn over earlier ones. */
  private addLayer(
    geometry: InstancedBufferGeometry,
    vertexShader: string,
    fragmentShader: string,
  ): void {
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
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = this.meshes.length;
    this.meshes.push(mesh);
    this.scene.add(mesh);
  }
}

function refresh(attributes: Record<string, InstancedBufferAttribute>): void {
  for (const attribute of Object.values(attributes))
    attribute.needsUpdate = true;
}
