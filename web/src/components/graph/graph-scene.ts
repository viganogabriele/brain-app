import ForceGraph3D, { type ForceGraph3DInstance } from "3d-force-graph";
import {
  AdditiveBlending,
  BufferAttribute,
  BufferGeometry,
  Color,
  Group,
  LineSegments,
  Mesh,
  MeshBasicMaterial,
  PerspectiveCamera,
  Points,
  RingGeometry,
  ShaderMaterial,
  SphereGeometry,
  Vector2,
  Vector3,
} from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";

import { adjacency, reducedMotion } from "./graph-view.ts";

export interface SceneNodeInput {
  id: string;
  title: string;
  collection: string | null;
  linkCount: number;
}

interface NodeView {
  group: Group;
  material: MeshBasicMaterial;
}

interface SceneNode {
  id: string;
  title: string;
  collection: string | null;
  linkCount: number;
  radius: number;
  colour: Color;
  x?: number;
  y?: number;
  z?: number;
  vx?: number;
  vy?: number;
  vz?: number;
  view?: NodeView;
  /** Animated 0–1 visibility, scale and spark pulse. */
  alpha: number;
  scale: number;
  pulse: number;
}

interface SceneLink {
  source: string | SceneNode;
  target: string | SceneNode;
}

interface LinkView {
  a: SceneNode;
  b: SceneNode;
  alpha: number;
}

interface Spark {
  link: number;
  t: number;
  speed: number;
  forward: boolean;
}

export interface SceneCallbacks {
  onNodeClick: (id: string) => void;
  onBackgroundClick: () => void;
  onFail: () => void;
}

const sphere = new SphereGeometry(1, 24, 18);
const maxSparks = 220;
const labelLimit = 18;

/** Additive, round, soft points sized in world units: node halos, synapse sparks and dust. */
function glowMaterial(core: number, falloff: number) {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    uniforms: {
      uScale: { value: 800 },
      uMaxSize: { value: 512 },
      uCore: { value: core },
      uFalloff: { value: falloff },
    },
    vertexShader: /* glsl */ `
      attribute float size;
      attribute float alpha;
      attribute vec3 tint;
      uniform float uScale;
      uniform float uMaxSize;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = alpha <= 0.002 ? 0.0 : min(uMaxSize, size * uScale / max(0.001, -mv.z));
        vTint = tint;
        vAlpha = alpha;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uCore;
      uniform float uFalloff;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vec2 p = gl_PointCoord * 2.0 - 1.0;
        float d = dot(p, p);
        if (d > 1.0) discard;
        float glow = exp(-d * uFalloff) * (1.0 - d);
        float core = smoothstep(0.08, 0.0, d);
        float a = (glow + core * uCore) * vAlpha;
        gl_FragColor = vec4(mix(vTint, vec3(1.0), core * uCore * 0.6), a);
      }
    `,
  });
}

function lineMaterial() {
  return new ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: AdditiveBlending,
    vertexShader: /* glsl */ `
      attribute float alpha;
      attribute vec3 tint;
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        vTint = tint;
        vAlpha = alpha;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vTint;
      varying float vAlpha;
      void main() {
        gl_FragColor = vec4(vTint, vAlpha);
      }
    `,
  });
}

function pointsLayer(count: number, material: ShaderMaterial) {
  const geometry = new BufferGeometry();
  geometry.setAttribute("position", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("tint", new BufferAttribute(new Float32Array(count * 3), 3));
  geometry.setAttribute("size", new BufferAttribute(new Float32Array(count), 1));
  geometry.setAttribute("alpha", new BufferAttribute(new Float32Array(count), 1));
  const points = new Points(geometry, material);
  points.frustumCulled = false;

  return points;
}

function attribute(object: Points | LineSegments, name: string) {
  const value = object.geometry.getAttribute(name);

  if (!(value instanceof BufferAttribute)) throw new Error(`Missing ${name} attribute`);

  return value;
}

/** Deterministic pseudo-random numbers so the star field is the same every visit. */
function random(seed: number) {
  let state = seed;

  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;

    return state / 4294967296;
  };
}

function ease(current: number, target: number, rate: number) {
  return current + (target - current) * rate;
}

export function nodeSize(linkCount: number) {
  return 2.4 + Math.sqrt(linkCount) * 1.5;
}

/**
 * A WebGL brain: 3d-force-graph runs the simulation, camera controls, picking and post-processing;
 * the glow layers (halos, links, sparks, dust) are batched into a few draw calls drawn here.
 */
export class GraphScene {
  private readonly graph: ForceGraph3DInstance;
  private readonly host: HTMLElement;
  private readonly labelsHost: HTMLElement;
  private readonly callbacks: SceneCallbacks;
  private readonly bloom: UnrealBloomPass;
  private readonly orbit: OrbitControls;
  private readonly camera: PerspectiveCamera;
  private readonly glows: ShaderMaterial[] = [];
  private nodes: SceneNode[] = [];
  private byId = new Map<string, SceneNode>();
  private links: LinkView[] = [];
  private neighbours = new Map<string, Set<string>>();
  private visible: ReadonlySet<string> = new Set();
  private visibleLinks: number[] = [];
  private selected: string | undefined;
  private hovered: string | undefined;
  private lit = new Set<string>();
  private hubs: string[] = [];
  private palette = new Map<string, Color>();
  private accent = new Color("#7c9cff");
  private linkLayer: LineSegments;
  private haloLayer: Points;
  private sparkLayer: Points;
  private dustLayer: Points;
  private starLayer: Points;
  private ring: Mesh<RingGeometry, MeshBasicMaterial>;
  private sparks: Spark[] = [];
  private emitDebt = 0;
  private lastFrame = performance.now();
  private labels = new Map<string, HTMLElement>();
  private ticks = 0;
  private touched = false;
  private pendingFocus: string | undefined;
  private resumeTimer: number | undefined;
  private flightTimer: number | undefined;
  private wasStill = false;
  private anchors = new Map<string | null, Vector3>();
  private disposed = false;
  private readonly scratch = new Vector3();
  private readonly onContextLost = (event: Event) => {
    event.preventDefault();
    this.callbacks.onFail();
  };

  constructor(host: HTMLElement, labelsHost: HTMLElement, callbacks: SceneCallbacks) {
    this.host = host;
    this.labelsHost = labelsHost;
    this.callbacks = callbacks;

    this.graph = new ForceGraph3D(host, {
      controlType: "orbit",
      rendererConfig: { antialias: true, alpha: true, powerPreference: "high-performance" },
    });

    const renderer = this.graph.renderer();
    const controls = this.graph.controls();
    const camera = this.graph.camera();

    // 3d-force-graph builds these from the "orbit" control type and its perspective camera.
    if (!(controls instanceof OrbitControls) || !(camera instanceof PerspectiveCamera))
      throw new Error("Unexpected 3D camera setup");
    this.orbit = controls;
    this.camera = camera;

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.75));
    renderer.setClearColor(0x000000, 0);
    renderer.domElement.addEventListener("webglcontextlost", this.onContextLost);

    this.graph
      .backgroundColor("rgba(0,0,0,0)")
      .showNavInfo(false)
      .width(Math.max(1, host.clientWidth))
      .height(Math.max(1, host.clientHeight))
      .nodeLabel(() => "")
      .nodeThreeObject((node) => this.nodeObject(String(node.id)))
      .nodeVisibility((node) => this.visible.has(String(node.id)))
      .linkVisibility(false)
      .enableNodeDrag(true)
      .cooldownTicks(260)
      .d3AlphaDecay(0.028)
      .d3VelocityDecay(0.32)
      .onNodeHover((node) => this.hover(node ? String(node.id) : undefined))
      .onNodeClick((node) => this.callbacks.onNodeClick(String(node.id)))
      .onBackgroundClick(() => this.callbacks.onBackgroundClick())
      .onNodeDrag(() => this.interacted())
      .onEngineTick(() => this.tick())
      .onEngineStop(() => this.settled());

    this.graph.d3Force("charge")?.strength(-110).distanceMax(520);
    this.graph.d3Force("link")?.distance(42).strength(0.45);
    this.graph.d3Force("cluster", this.clusterForce());

    this.bloom = new UnrealBloomPass(
      new Vector2(host.clientWidth, host.clientHeight),
      0.85,
      0.55,
      0.2,
    );
    const composer = this.graph.postProcessingComposer();
    composer.addPass(this.bloom);
    composer.addPass(new OutputPass());

    controls.minDistance = 18;
    controls.maxDistance = 1800;
    controls.rotateSpeed = 0.55;
    controls.zoomSpeed = 0.9;
    controls.addEventListener("start", this.onControlStart);
    controls.addEventListener("end", this.onControlEnd);

    const scene = this.graph.scene();

    this.starLayer = this.stars();
    this.dustLayer = this.dust();
    this.linkLayer = new LineSegments(new BufferGeometry(), lineMaterial());
    this.linkLayer.frustumCulled = false;
    this.haloLayer = pointsLayer(0, this.glow(0, 3.2));
    this.sparkLayer = pointsLayer(maxSparks, this.glow(1.4, 5));

    this.ring = new Mesh(
      new RingGeometry(1.55, 1.72, 72),
      new MeshBasicMaterial({
        transparent: true,
        opacity: 0,
        depthWrite: false,
        blending: AdditiveBlending,
      }),
    );

    scene.add(
      this.starLayer,
      this.dustLayer,
      this.linkLayer,
      this.haloLayer,
      this.sparkLayer,
      this.ring,
    );
    scene.onBeforeRender = () => this.frame();
    this.applyMotion();
  }

  // ── Public API ────────────────────────────────────────────────────────────

  setPalette(palette: Map<string, string>, accent: string) {
    this.palette = new Map([...palette].map(([key, value]) => [key, new Color(value)]));
    this.accent = new Color(accent || "#7c9cff");
    this.ring.material.color.copy(this.accent);

    for (const node of this.nodes) this.paint(node);
    this.writeLinkTints();
  }

  setGraph(nodes: SceneNodeInput[], edges: { source: string; target: string }[]) {
    const previous = this.byId;

    // Settle most of the layout before the first frame; the rest eases in on screen.
    this.graph.warmupTicks(
      previous.size ? 0 : Math.round(Math.min(260, 30000 / Math.max(1, nodes.length))),
    );

    this.nodes = nodes.map((input) => {
      const old = previous.get(input.id);

      const node: SceneNode = {
        id: input.id,
        title: input.title,
        collection: input.collection,
        linkCount: input.linkCount,
        radius: nodeSize(input.linkCount),
        colour: new Color(),
        alpha: old?.alpha ?? 0,
        scale: old?.scale ?? 0.4,
        pulse: 0,
      };

      if (old?.x !== undefined) Object.assign(node, { x: old.x, y: old.y, z: old.z });
      this.paint(node);

      return node;
    });

    this.byId = new Map(this.nodes.map((node) => [node.id, node]));

    this.links = edges.flatMap((edge) => {
      const a = this.byId.get(edge.source);
      const b = this.byId.get(edge.target);

      return a && b ? [{ a, b, alpha: 0 }] : [];
    });

    this.neighbours = adjacency(edges);
    this.hubs = this.nodes
      .filter((node) => node.linkCount > 0)
      .toSorted((a, b) => b.linkCount - a.linkCount)
      .slice(0, 7)
      .map((node) => node.id);

    // Spread collections over a sphere (golden spiral) so each one gathers in its own lobe.
    const names = [...new Set(this.nodes.map((node) => node.collection))];
    const spread = 30 + Math.sqrt(this.nodes.length) * 7;
    this.anchors = new Map(
      names.map((name, index) => {
        const y = names.length === 1 ? 0 : 1 - (index / (names.length - 1)) * 2;
        const ring = Math.sqrt(1 - y * y);
        const theta = index * 2.399963;
        const anchor = new Vector3(Math.cos(theta) * ring, y, Math.sin(theta) * ring);

        return [name, anchor.multiplyScalar(spread)];
      }),
    );

    this.sparks = [];
    this.resizeLayers();
    this.refreshVisibleLinks();
    this.refreshLit();

    this.graph.graphData({
      nodes: this.nodes,
      links: this.links.map((link): SceneLink => ({ source: link.a.id, target: link.b.id })),
    });
  }

  setVisible(visible: ReadonlySet<string>) {
    this.visible = visible;
    this.graph.nodeVisibility((node) => this.visible.has(String(node.id)));
    this.refreshVisibleLinks();
    this.refreshLit();
  }

  setSelected(id: string | undefined) {
    if (id === this.selected) return;
    this.selected = id;
    this.refreshLit();
  }

  /** Bring a node into view: a slow dolly that ends looking at it. */
  flyTo(id: string, duration = 1300) {
    const node = this.byId.get(id);

    if (!node || node.x === undefined) {
      this.pendingFocus = id;

      return;
    }

    this.touched = true;
    const camera = this.camera;
    const target = new Vector3(node.x, node.y ?? 0, node.z ?? 0);
    const direction = camera.position.clone().sub(target);

    // Frame the page with its neighbours, so the selection shows its context instead of filling the
    // view with one glowing sphere.
    let reach = node.radius * 4;

    for (const near of this.neighbours.get(id) ?? []) {
      const other = this.byId.get(near);

      if (other?.x !== undefined && this.visible.has(near))
        reach = Math.max(
          reach,
          this.scratch.set(other.x, other.y ?? 0, other.z ?? 0).distanceTo(target) +
            other.radius * 2,
        );
    }

    const vertical = (camera.fov * Math.PI) / 360;
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);

    const distance = Math.min(
      this.orbit.maxDistance,
      Math.max(90, (reach * 1.15) / Math.sin(Math.min(vertical, horizontal))),
    );

    if (direction.lengthSq() < 1e-6) direction.set(0, 0, 1);
    direction.normalize().multiplyScalar(distance);
    const position = target.clone().add(direction);

    this.flight(this.instant() ? 0 : duration);
    this.graph.cameraPosition(position, target, this.instant() ? 0 : duration);
  }

  zoomBy(factor: number) {
    this.touched = true;
    const camera = this.camera;
    const controls = this.controls();
    const target = controls.target.clone();
    const offset = camera.position.clone().sub(target);

    const distance = Math.min(
      controls.maxDistance,
      Math.max(controls.minDistance, offset.length() / factor),
    );

    offset.setLength(distance);
    const duration = this.instant() ? 0 : 480;
    this.flight(duration);
    this.graph.cameraPosition(target.clone().add(offset), target, duration);
  }

  /** Frame every visible page: a bounding sphere seen from the current viewing angle. */
  fit(duration = 900) {
    const shown = this.nodes.filter((node) => this.visible.has(node.id) && node.x !== undefined);

    if (!shown.length) return;
    const centre = new Vector3();

    for (const node of shown) centre.add(this.scratch.set(node.x ?? 0, node.y ?? 0, node.z ?? 0));

    centre.divideScalar(shown.length);
    let radius = 0;

    for (const node of shown) {
      const distance = this.scratch.set(node.x ?? 0, node.y ?? 0, node.z ?? 0).distanceTo(centre);

      radius = Math.max(radius, distance + node.radius * 1.5);
    }

    const camera = this.camera;
    const vertical = (camera.fov * Math.PI) / 360;
    const horizontal = Math.atan(Math.tan(vertical) * camera.aspect);
    const distance = Math.max(60, (radius * 1.08) / Math.sin(Math.min(vertical, horizontal)));
    const direction = camera.position.clone().sub(this.controls().target);

    if (direction.lengthSq() < 1e-6) direction.set(0, 0, 1);
    direction.setLength(distance);
    const time = this.instant() ? 0 : duration;

    this.flight(time);
    this.graph.cameraPosition(centre.clone().add(direction), centre, time);
  }

  resize(width: number, height: number) {
    if (width < 1 || height < 1) return;
    this.graph.width(width).height(height);
    this.bloom.setSize(width, height);
  }

  /** The initial view: the focused page, or the whole graph. */
  frameInitial(focus: string | undefined) {
    this.pendingFocus = focus;
    this.touched = false;

    if (this.ticks > 0) this.applyInitial(true);
  }

  dispose() {
    this.disposed = true;
    window.clearTimeout(this.resumeTimer);
    window.clearTimeout(this.flightTimer);
    const renderer = this.graph.renderer();
    const controls = this.controls();
    controls.removeEventListener("start", this.onControlStart);
    controls.removeEventListener("end", this.onControlEnd);
    renderer.domElement.removeEventListener("webglcontextlost", this.onContextLost);
    this.graph.scene().onBeforeRender = () => {};

    // eslint-disable-next-line no-underscore-dangle -- 3d-force-graph's documented teardown
    this.graph._destructor();
    this.bloom.dispose();
    renderer.forceContextLoss();
    this.labelsHost.replaceChildren();
    this.labels.clear();
    this.host.replaceChildren();
  }

  // ── Internals ─────────────────────────────────────────────────────────────

  private glow(core: number, falloff: number) {
    const material = glowMaterial(core, falloff);
    this.glows.push(material);

    return material;
  }

  private controls() {
    return this.orbit;
  }

  private instant() {
    return reducedMotion();
  }

  private readonly onControlStart = () => {
    this.interacted();
  };

  private readonly onControlEnd = () => {
    this.scheduleResume(5000);
  };

  private interacted() {
    this.touched = true;
    this.pendingFocus = undefined;
    this.controls().autoRotate = false;
    window.clearTimeout(this.resumeTimer);
  }

  private scheduleResume(delay: number) {
    window.clearTimeout(this.resumeTimer);
    this.resumeTimer = window.setTimeout(() => this.applyMotion(), delay);
  }

  /** Auto-rotation pauses for a camera flight so the two never fight. */
  private flight(duration: number) {
    this.controls().autoRotate = false;
    window.clearTimeout(this.flightTimer);
    this.flightTimer = window.setTimeout(() => this.applyMotion(), duration + 2500);
  }

  private applyMotion() {
    if (this.disposed) return;
    const still = this.instant();
    const controls = this.controls();
    controls.autoRotate = !still;
    controls.autoRotateSpeed = 0.32;
    controls.enableDamping = !still;
    controls.dampingFactor = 0.075;
  }

  private tick() {
    this.ticks++;

    if (this.ticks === 1) this.applyInitial(false);
  }

  private settled() {
    if (!this.touched) this.applyInitial(true);
  }

  private applyInitial(animate: boolean) {
    if (this.touched) return;
    const focus = this.pendingFocus;

    if (focus && this.byId.get(focus)?.x !== undefined) {
      this.flyTo(focus, animate ? 1200 : 0);
      this.touched = false;
    } else this.fit(animate ? 1100 : 0);
  }

  private clusterForce() {
    const force = (alpha: number) => {
      for (const node of this.nodes) {
        const anchor = this.anchors.get(node.collection);

        if (!anchor || node.x === undefined) continue;
        const k = 0.018 * alpha;
        node.vx = (node.vx ?? 0) + (anchor.x - node.x) * k;
        node.vy = (node.vy ?? 0) + (anchor.y - (node.y ?? 0)) * k;
        node.vz = (node.vz ?? 0) + (anchor.z - (node.z ?? 0)) * k;
      }
    };

    return Object.assign(force, { initialize: () => {} });
  }

  private paint(node: SceneNode) {
    node.colour.copy(
      this.palette.get(node.collection ?? "") ?? this.palette.get("") ?? new Color("#e6e8ef"),
    );

    if (node.view) node.view.material.color.copy(node.colour).lerp(new Color(1, 1, 1), 0.28);
  }

  private nodeObject(id: string) {
    const node = this.byId.get(id);

    if (!node) return new Group();

    const material = new MeshBasicMaterial({
      color: node.colour.clone().lerp(new Color(1, 1, 1), 0.28),
      transparent: true,
      opacity: node.alpha,
    });

    const group = new Group();
    group.add(new Mesh(sphere, material));
    group.scale.setScalar(node.radius * node.scale);
    node.view = { group, material };

    return group;
  }

  private hover(id: string | undefined) {
    if (id === this.hovered) return;
    this.hovered = id;
    this.refreshLit();
  }

  private refreshLit() {
    const lit = new Set<string>();

    for (const id of [this.selected, this.hovered]) {
      if (!id || !this.visible.has(id)) continue;
      lit.add(id);

      for (const other of this.neighbours.get(id) ?? [])
        if (this.visible.has(other)) lit.add(other);
    }

    this.lit = lit;
  }

  private refreshVisibleLinks() {
    this.visibleLinks = [];
    this.links.forEach((link, index) => {
      if (this.visible.has(link.a.id) && this.visible.has(link.b.id)) this.visibleLinks.push(index);
    });
  }

  private resizeLayers() {
    const nodeCount = this.nodes.length;
    const halo = this.haloLayer.geometry;

    halo.setAttribute("position", new BufferAttribute(new Float32Array(nodeCount * 3), 3));
    halo.setAttribute("tint", new BufferAttribute(new Float32Array(nodeCount * 3), 3));
    halo.setAttribute("size", new BufferAttribute(new Float32Array(nodeCount), 1));
    halo.setAttribute("alpha", new BufferAttribute(new Float32Array(nodeCount), 1));

    const lines = this.linkLayer.geometry;
    const vertices = this.links.length * 2;
    lines.setAttribute("position", new BufferAttribute(new Float32Array(vertices * 3), 3));
    lines.setAttribute("tint", new BufferAttribute(new Float32Array(vertices * 3), 3));
    lines.setAttribute("alpha", new BufferAttribute(new Float32Array(vertices), 1));

    this.writeLinkTints();
  }

  private writeLinkTints() {
    if (!this.linkLayer.geometry.getAttribute("tint")) return;
    const tint = attribute(this.linkLayer, "tint");

    this.links.forEach((link, index) => {
      tint.setXYZ(index * 2, link.a.colour.r, link.a.colour.g, link.a.colour.b);
      tint.setXYZ(index * 2 + 1, link.b.colour.r, link.b.colour.g, link.b.colour.b);
    });
    tint.needsUpdate = true;

    const halo = attribute(this.haloLayer, "tint");
    this.nodes.forEach((node, index) =>
      halo.setXYZ(index, node.colour.r, node.colour.g, node.colour.b),
    );
    halo.needsUpdate = true;
  }

  private stars() {
    const count = 1400;
    const layer = pointsLayer(count, this.glow(0.9, 6));
    const rand = random(7);
    const position = attribute(layer, "position");
    const tint = attribute(layer, "tint");
    const size = attribute(layer, "size");
    const alpha = attribute(layer, "alpha");

    const tones = [
      new Color("#9fb4ff"),
      new Color("#c9a7ff"),
      new Color("#ffffff"),
      new Color("#7de3f0"),
    ];

    for (let index = 0; index < count; index++) {
      const u = rand() * 2 - 1;
      const theta = rand() * Math.PI * 2;
      const ring = Math.sqrt(1 - u * u);
      const distance = 900 + rand() * 1500;
      position.setXYZ(
        index,
        Math.cos(theta) * ring * distance,
        u * distance,
        Math.sin(theta) * ring * distance,
      );
      const tone = tones[Math.floor(rand() * tones.length)] ?? tones[0];

      if (tone) tint.setXYZ(index, tone.r, tone.g, tone.b);
      size.setX(index, (2 + rand() * 4.5) * (distance / 1200));
      alpha.setX(index, 0.12 + rand() ** 3 * 0.65);
    }

    return layer;
  }

  private dust() {
    const count = 320;
    const layer = pointsLayer(count, this.glow(0, 2.5));
    const rand = random(19);
    const position = attribute(layer, "position");
    const tint = attribute(layer, "tint");
    const size = attribute(layer, "size");
    const alpha = attribute(layer, "alpha");

    for (let index = 0; index < count; index++) {
      const u = rand() * 2 - 1;
      const theta = rand() * Math.PI * 2;
      const ring = Math.sqrt(1 - u * u);
      const distance = 40 + rand() ** 0.7 * 420;
      position.setXYZ(
        index,
        Math.cos(theta) * ring * distance,
        u * distance * 0.8,
        Math.sin(theta) * ring * distance,
      );
      tint.setXYZ(index, 0.62, 0.66, 1);
      size.setX(index, 1.2 + rand() * 2.4);
      alpha.setX(index, 0.05 + rand() * 0.14);
    }

    return layer;
  }

  private emit(linkIndex: number) {
    if (this.sparks.length >= maxSparks) return;
    const link = this.links[linkIndex];

    if (!link) return;

    const length = Math.hypot(
      (link.a.x ?? 0) - (link.b.x ?? 0),
      (link.a.y ?? 0) - (link.b.y ?? 0),
      (link.a.z ?? 0) - (link.b.z ?? 0),
    );

    let forward = Math.random() < 0.5;

    if (this.selected && (link.a.id === this.selected || link.b.id === this.selected))
      forward = link.a.id === this.selected; // impulses leave the selected page

    this.sparks.push({
      link: linkIndex,
      t: 0,
      speed: Math.min(1.4, 38 / Math.max(10, length)) * (0.8 + Math.random() * 0.5),
      forward,
    });
  }

  private frame() {
    if (this.disposed) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.lastFrame) / 1000);
    this.lastFrame = now;
    const still = this.instant();

    if (still !== this.wasStill) {
      this.wasStill = still;
      this.applyMotion();
    }

    const camera = this.camera;
    const renderer = this.graph.renderer();
    const scale = renderer.domElement.height / (2 * Math.tan((camera.fov * Math.PI) / 360));

    // However close the camera gets, a glow never grows past a fraction of the view: stacked
    // additive halos would otherwise wash the whole canvas out to white.
    const maxSize = renderer.domElement.height * 0.16;

    for (const material of this.glows) {
      const uniform = material.uniforms.uScale;
      const limit = material.uniforms.uMaxSize;

      if (uniform) uniform.value = scale;

      if (limit) limit.value = maxSize;
    }

    const rate = 1 - Math.exp(-dt * (still ? 60 : 9));
    const focused = this.lit.size > 0;
    const time = now / 1000;

    // Nodes and their halos.
    const haloPosition = attribute(this.haloLayer, "position");
    const haloSize = attribute(this.haloLayer, "size");
    const haloAlpha = attribute(this.haloLayer, "alpha");

    this.nodes.forEach((node, index) => {
      const shown = this.visible.has(node.id);
      const inFocus = !focused || this.lit.has(node.id);
      const isSelected = node.id === this.selected;
      const isHovered = node.id === this.hovered;
      node.alpha = ease(node.alpha, shown ? (inFocus ? 1 : 0.13) : 0, rate);
      node.scale = ease(node.scale, isSelected ? 1.5 : isHovered ? 1.3 : 1, rate);
      node.pulse = still ? 0 : Math.max(0, node.pulse - dt * 1.6);

      const view = node.view;

      if (view) {
        view.material.opacity = Math.min(1, node.alpha);
        view.group.scale.setScalar(node.radius * node.scale * (1 + node.pulse * 0.18));
      }

      haloPosition.setXYZ(index, node.x ?? 0, node.y ?? 0, node.z ?? 0);
      const breathe = isSelected && !still ? 1 + Math.sin(time * 2.4) * 0.12 : 1;
      haloSize.setX(index, node.radius * node.scale * (4.6 + node.pulse * 3) * breathe);
      const base = 0.34 + Math.min(0.3, node.linkCount * 0.02);
      haloAlpha.setX(
        index,
        shown ? node.alpha * (base + (isSelected ? 0.35 : 0) + node.pulse * 0.55) : 0,
      );
    });

    haloPosition.needsUpdate = true;
    haloSize.needsUpdate = true;
    haloAlpha.needsUpdate = true;

    // Links: a gradient from one page's colour to the other's.
    const linkPosition = attribute(this.linkLayer, "position");
    const linkAlpha = attribute(this.linkLayer, "alpha");

    this.links.forEach((link, index) => {
      const shown = this.visible.has(link.a.id) && this.visible.has(link.b.id);

      const touches =
        link.a.id === this.selected ||
        link.b.id === this.selected ||
        link.a.id === this.hovered ||
        link.b.id === this.hovered;

      link.alpha = ease(link.alpha, shown ? (focused ? (touches ? 0.9 : 0.025) : 0.2) : 0, rate);
      linkPosition.setXYZ(index * 2, link.a.x ?? 0, link.a.y ?? 0, link.a.z ?? 0);
      linkPosition.setXYZ(index * 2 + 1, link.b.x ?? 0, link.b.y ?? 0, link.b.z ?? 0);
      linkAlpha.setX(index * 2, link.alpha * Math.min(1, link.a.alpha + 0.2));
      linkAlpha.setX(index * 2 + 1, link.alpha * Math.min(1, link.b.alpha + 0.2));
    });

    linkPosition.needsUpdate = true;
    linkAlpha.needsUpdate = true;

    this.updateSparks(dt, still, focused);
    this.updateRing(camera, rate, time, still);

    if (!still) this.starLayer.rotation.y += dt * 0.004;

    if (!still) this.dustLayer.rotation.y -= dt * 0.01;

    this.updateLabels(camera);
  }

  private updateSparks(dt: number, still: boolean, focused: boolean) {
    const position = attribute(this.sparkLayer, "position");
    const tint = attribute(this.sparkLayer, "tint");
    const size = attribute(this.sparkLayer, "size");
    const alpha = attribute(this.sparkLayer, "alpha");

    if (still) {
      this.sparks = [];
    } else if (this.visibleLinks.length) {
      // Background chatter, plus a steady volley along the focused page's links.
      this.emitDebt += dt * Math.min(14, 1.5 + this.visibleLinks.length * 0.07);

      while (this.emitDebt >= 1) {
        this.emitDebt -= 1;
        const pick = this.visibleLinks[Math.floor(Math.random() * this.visibleLinks.length)];

        if (pick !== undefined) this.emit(pick);
      }

      if (focused && this.selected) {
        const own = this.visibleLinks.filter((index) => {
          const link = this.links[index];

          return link && (link.a.id === this.selected || link.b.id === this.selected);
        });

        if (own.length && Math.random() < dt * Math.min(9, 2 + own.length)) {
          const pick = own[Math.floor(Math.random() * own.length)];

          if (pick !== undefined) this.emit(pick);
        }
      }
    }

    const white = new Color(1, 1, 1);
    const colour = new Color();
    let count = 0;

    this.sparks = this.sparks.filter((spark) => {
      const link = this.links[spark.link];

      if (!link) return false;
      spark.t += dt * spark.speed;
      const [from, to] = spark.forward ? [link.a, link.b] : [link.b, link.a];

      if (spark.t >= 1) {
        to.pulse = Math.min(1, to.pulse + 0.7);

        return false;
      }

      const t = spark.t;
      position.setXYZ(
        count,
        (from.x ?? 0) + ((to.x ?? 0) - (from.x ?? 0)) * t,
        (from.y ?? 0) + ((to.y ?? 0) - (from.y ?? 0)) * t,
        (from.z ?? 0) + ((to.z ?? 0) - (from.z ?? 0)) * t,
      );
      colour.copy(from.colour).lerp(to.colour, t).lerp(white, 0.35);
      tint.setXYZ(count, colour.r, colour.g, colour.b);
      size.setX(count, 4.2);
      const shown = this.visible.has(link.a.id) && this.visible.has(link.b.id);
      const dim = focused && !this.lit.has(link.a.id) && !this.lit.has(link.b.id) ? 0.15 : 1;
      alpha.setX(count, shown ? Math.sin(Math.PI * t) * 0.95 * dim : 0);
      count++;

      return true;
    });

    for (let index = count; index < maxSparks; index++) alpha.setX(index, 0);
    position.needsUpdate = true;
    tint.needsUpdate = true;
    size.needsUpdate = true;
    alpha.needsUpdate = true;
  }

  private updateRing(camera: PerspectiveCamera, rate: number, time: number, still: boolean) {
    const node = this.selected ? this.byId.get(this.selected) : undefined;
    const shown = node && this.visible.has(node.id);
    const material = this.ring.material;
    material.opacity = ease(material.opacity, shown ? 0.85 : 0, rate);

    if (node) {
      this.ring.position.set(node.x ?? 0, node.y ?? 0, node.z ?? 0);
      const wobble = still ? 1 : 1 + Math.sin(time * 2.4) * 0.05;
      this.ring.scale.setScalar(node.radius * node.scale * wobble);
    }

    this.ring.quaternion.copy(camera.quaternion);
    this.ring.visible = material.opacity > 0.01;
    this.ring.updateMatrixWorld();
  }

  private updateLabels(camera: PerspectiveCamera) {
    const width = this.host.clientWidth;
    const height = this.host.clientHeight;
    const wanted = new Map<string, string>();

    const add = (id: string | undefined, kind: string) => {
      if (id && this.visible.has(id) && !wanted.has(id) && wanted.size < labelLimit)
        wanted.set(id, kind);
    };

    add(this.selected, "selected");
    add(this.hovered, "hovered");

    if (this.lit.size) {
      for (const id of this.lit) add(id, "near");
    } else {
      for (const id of this.hubs) add(id, "hub");
    }

    for (const [id, element] of this.labels) {
      if (!wanted.has(id)) {
        element.remove();
        this.labels.delete(id);
      }
    }

    const scale = height / (2 * Math.tan((camera.fov * Math.PI) / 360));
    // Screen boxes of the labels placed so far; a label that would overlap one is hidden.
    const placed: { x: number; y: number; w: number }[] = [];

    for (const [id, kind] of wanted) {
      const node = this.byId.get(id);

      if (!node || node.x === undefined) continue;
      let element = this.labels.get(id);

      if (!element) {
        element = document.createElement("div");
        element.setAttribute("data-graph-label", "");
        element.textContent = node.title.length > 36 ? `${node.title.slice(0, 35)}…` : node.title;
        this.labelsHost.append(element);
        this.labels.set(id, element);
      }

      element.dataset.kind = kind;
      const point = this.scratch.set(node.x, node.y ?? 0, node.z ?? 0);
      const depth = -point.clone().applyMatrix4(camera.matrixWorldInverse).z;
      point.project(camera);

      if (depth <= 0 || point.z > 1) {
        element.style.opacity = "0";
        continue;
      }

      const x = ((point.x + 1) / 2) * width;
      const y = ((1 - point.y) / 2) * height + (node.radius * node.scale * scale) / depth + 6;

      const fade =
        kind === "selected" || kind === "hovered" ? 1 : Math.min(1, Math.max(0.35, 260 / depth));

      const w = Math.min(260, element.textContent.length * 6.6 + 20);

      if (placed.some((box) => Math.abs(box.x - x) < (box.w + w) / 2 && Math.abs(box.y - y) < 22)) {
        element.style.opacity = "0";
        continue;
      }

      placed.push({ x, y, w });

      element.style.opacity = String(Math.min(1, node.alpha) * fade);
      element.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0) translateX(-50%)`;
    }
  }
}
