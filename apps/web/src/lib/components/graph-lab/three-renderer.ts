import {
  Color,
  DataTexture,
  FloatType,
  GLSL3,
  InstancedBufferAttribute,
  InstancedBufferGeometry,
  LinearSRGBColorSpace,
  BufferAttribute,
  Mesh,
  OrthographicCamera,
  RGFormat,
  RawShaderMaterial,
  Scene,
  Vector2,
  WebGLRenderer,
  type IUniform,
} from "three";
import {
  TEXTURE_WIDTH,
  focusOn,
  type Camera,
  type Focus,
  type Size,
} from "graph-lab-engine";
import { ArtTexture } from "./art-texture";
import { LabelLayer } from "./label-layer";
import type {
  LabColours,
  LabRenderer,
  NodeArt,
  RendererOptions,
} from "./lab-renderer";
import {
  EDGE_FRAGMENT,
  EDGE_VERTEX,
  NODE_FRAGMENT,
  NODE_VERTEX,
} from "./three-shaders";

const MAX_PIXEL_RATIO = 2;

/** Keeps the theme's own values: the shaders write straight to the screen. */
const colour = (value: string) =>
  new Color().setStyle(value, LinearSRGBColorSpace);

function quads(corners: number[], count: number): InstancedBufferGeometry {
  const geometry = new InstancedBufferGeometry();
  geometry.setAttribute(
    "position",
    new BufferAttribute(new Float32Array(corners), 3),
  );
  geometry.setIndex([0, 1, 2, 2, 1, 3]);
  geometry.instanceCount = count;
  return geometry;
}

/** Draws all edges in one call and all nodes in another. */
export class ThreeRenderer implements LabRenderer {
  private readonly renderer: WebGLRenderer;
  private readonly scene = new Scene();
  /** Unused by the shaders, which place everything themselves. */
  private readonly camera = new OrthographicCamera();
  private readonly positions: DataTexture;
  private readonly art: ArtTexture;
  private readonly labels: LabelLayer;
  private readonly nodes: InstancedBufferGeometry;
  private readonly edges: InstancedBufferGeometry;
  private readonly materials: RawShaderMaterial[] = [];
  private readonly uniforms: Record<string, IUniform>;
  private focus: Focus;
  private destroyed = false;

  constructor(
    { host, graph, xy, size }: RendererOptions,
    colours: LabColours,
    private readonly now: () => number = () => performance.now(),
  ) {
    this.renderer = new WebGLRenderer({ antialias: false, alpha: true });
    this.positions = new DataTexture(
      xy as Float32Array<ArrayBuffer>,
      TEXTURE_WIDTH,
      xy.length / 2 / TEXTURE_WIDTH,
      RGFormat,
      FloatType,
    );
    this.positions.needsUpdate = true;
    this.art = new ArtTexture(graph.nodes.length);
    this.labels = new LabelLayer(graph, xy, colours);
    this.focus = focusOn(graph, new Set());
    this.uniforms = {
      positions: { value: this.positions },
      centre: { value: new Vector2() },
      viewport: { value: new Vector2() },
      zoom: { value: 1 },
      art: { value: this.art.texture },
      edge: { value: colour(colours.edge) },
      highlight: { value: colour(colours.highlight) },
    };

    this.edges = quads(
      [0, -1, 0, 0, 1, 0, 1, -1, 0, 1, 1, 0],
      graph.links.length,
    );
    this.edges.setAttribute(
      "ends",
      new InstancedBufferAttribute(graph.edges, 2),
    );
    this.nodes = quads(
      [-1, -1, 0, -1, 1, 0, 1, -1, 0, 1, 1, 0],
      graph.nodes.length,
    );
    const fill = new Float32Array(graph.nodes.length * 3);
    const border = new Float32Array(graph.nodes.length * 3);
    const byType = new Map<string, { fill: Color; border: Color }>();
    graph.nodes.forEach(({ type }, i) => {
      let tone = byType.get(type);
      if (!tone) {
        const css = colours.node(type);
        tone = { fill: colour(css.fill), border: colour(css.border) };
        byType.set(type, tone);
      }
      tone.fill.toArray(fill, i * 3);
      tone.border.toArray(border, i * 3);
    });
    const perNode = (values: Float32Array, size: number) =>
      new InstancedBufferAttribute(values, size);
    this.nodes.setAttribute("radius", perNode(graph.radius, 1));
    this.nodes.setAttribute("fill", perNode(fill, 3));
    this.nodes.setAttribute("border", perNode(border, 3));
    this.nodes.setAttribute(
      "layer",
      perNode(new Float32Array(graph.nodes.length).fill(-1), 1),
    );
    this.setFocus(this.focus);

    this.addLayer(this.edges, EDGE_VERTEX, EDGE_FRAGMENT, 0);
    this.addLayer(this.nodes, NODE_VERTEX, NODE_FRAGMENT, 1);
    for (const canvas of [this.renderer.domElement, this.labels.canvas]) {
      canvas.style.cssText = "position:absolute;inset:0;width:100%;height:100%";
      host.append(canvas);
    }
    this.resize(size);
  }

  draw(camera: Camera, moved: boolean): void {
    if (moved) this.positions.needsUpdate = true;
    this.uniforms.centre.value.set(camera.x, camera.y);
    this.uniforms.zoom.value = camera.zoom;
    this.art.upload(this.now());
    this.renderer.render(this.scene, this.camera);
    this.labels.draw(camera, this.focus);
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
    const emphasise = (geometry: InstancedBufferGeometry, by: Uint8Array) =>
      geometry.setAttribute(
        "emphasis",
        new InstancedBufferAttribute(Float32Array.from(by), 1),
      );
    emphasise(this.nodes, focus.nodes);
    emphasise(this.edges, focus.edges);
  }

  setArt(node: number, art: NodeArt): void {
    void this.art
      .layerFor(art)
      .then((layer) => {
        if (this.destroyed) return;
        const layers = this.nodes.getAttribute("layer");
        layers.setX(node, layer);
        (layers as InstancedBufferAttribute).needsUpdate = true;
      })
      // The node keeps its plain colour when its picture cannot be read.
      .catch(() => {});
  }

  destroy(): void {
    this.destroyed = true;
    this.nodes.dispose();
    this.edges.dispose();
    for (const material of this.materials) material.dispose();
    this.positions.dispose();
    this.art.texture.dispose();
    this.renderer.dispose();
    // Browsers only allow a few live contexts, so give this one back now.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
    this.labels.canvas.remove();
  }

  private addLayer(
    geometry: InstancedBufferGeometry,
    vertexShader: string,
    fragmentShader: string,
    order: number,
  ): void {
    const material = new RawShaderMaterial({
      glslVersion: GLSL3,
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthTest: false,
      depthWrite: false,
    });
    const mesh = new Mesh(geometry, material);
    mesh.frustumCulled = false;
    mesh.renderOrder = order;
    this.materials.push(material);
    this.scene.add(mesh);
  }
}
