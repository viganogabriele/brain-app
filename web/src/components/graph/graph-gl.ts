import { arc, type Star } from "./constellation.ts";
import { cortexMesh, stride } from "./cortex.ts";
import { gpuAvailable } from "./graph-view.ts";

export interface Pose {
  yaw: number;
  pitch: number;
  zoom: number;
  x: number;
  y: number;
  z: number;
}

export interface Frame {
  pose: Pose;
  width: number;
  height: number;
  /** CSS pixels per world unit. */
  scale: number;
  /** Device pixels per CSS pixel. */
  ratio: number;
  coarse: boolean;
  /** The page everything else dims around, and how far that dimming has progressed (0–1). */
  active?: Star;
  focus: { x: number; y: number; z: number };
  dim: number;
  /** Position of the impulse leaving the active page along its links; outside 0–1 it is invisible. */
  pulse: number;
  /** 0–1 while the cortex lights up from its centre. */
  wake: number;
}

const camera = `
uniform vec3 center;
uniform vec4 rotation;
uniform vec2 scale;
vec3 rotate(vec3 p){
 float d=p.z*rotation.x-p.x*rotation.y;
 return vec3(p.x*rotation.x+p.z*rotation.y,p.y*rotation.z-d*rotation.w,p.y*rotation.w+d*rotation.z);
}
vec4 project(vec3 p){
 vec3 q=rotate(p-center);
 return vec4(q.xy*scale,-q.z*.22,1.-q.z/3.8);
}`;

const cortexVertex = `#version 300 es
layout(location=0) in vec4 point;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 tone;
${camera}
out vec3 N,P,tint;
out float relief;
void main(){
 P=point.xyz;
 gl_Position=project(P);
 N=rotate(normal);
 tint=tone;
 relief=point.w;
}`;

const cortexFragment = `#version 300 es
precision highp float;
in vec3 N,P,tint;
in float relief;
uniform vec3 ink,ground,focus;
uniform float dim,wake;
out vec4 color;
void main(){
 vec3 n=normalize(N);
 float light=max(0.,dot(n,normalize(vec3(-.5,-.7,.7))));
 float edge=pow(1.-abs(n.z),2.5);
 float spec=pow(max(0.,dot(n,normalize(vec3(-.27,-.34,1.)))),18.);
 float h=47.*P.y+8.*sin(3.*P.x+P.z)+9.*P.z+2.*sin(9.*P.x+P.y*4.);
 // Contours thinner than a pixel melt into the surface instead of shimmering.
 float w=fwidth(h);
 float fiber=(1.-smoothstep(0.,max(.055,w*.9),abs(fract(h)-.5)))*(1.-smoothstep(.28,.75,w));
 float lit=smoothstep(0.,.35,wake*1.5-length(P));
 float front=lit*(1.-lit)*4.;
 vec3 base=mix(ground,tint,.07+.29*light+.25*edge);
 base+=tint*fiber*(.14+.25*light+.8*front)+ink*(.24*spec+.1*edge)+tint*front*.35;
 vec3 away=P-focus;
 float near=mix(1.,.2+.8*exp(-3.5*dot(away,away)),dim);
 color=vec4(mix(ground,base,(.24+.76*relief)*near*max(lit,.06)),1.);
}`;

/** Floats per ribbon vertex: position, progress, direction, side, tone, both page indices. */
const ribbon = [4, 4, 3, 2];
const ribbonFloats = 13;

/** Links are ribbons along precomputed arcs, given their width in screen space. */
const linkVertex = `#version 300 es
layout(location=0) in vec4 point;
layout(location=1) in vec4 ahead;
layout(location=2) in vec3 tone;
layout(location=3) in vec2 ends;
${camera}
uniform vec2 viewport;
uniform float chosen,ratio,pulse,strength;
out vec3 tint;
out float across,lit,glow;
void main(){
 across=ahead.w;
 tint=tone;
 lit=chosen>=0.&&(ends.x==chosen||ends.y==chosen)?1.:0.;
 float d=((ends.y==chosen?1.-point.w:point.w)-pulse)*8.;
 glow=lit*exp(-d*d);
 // The pass behind the cortex only shows lit links.
 if(strength<1.&&lit==0.){gl_Position=vec4(2.,2.,2.,1.);return;}
 vec4 a=project(point.xyz),b=project(point.xyz+ahead.xyz);
 vec2 along=(b.xy/b.w-a.xy/a.w)*viewport;
 vec2 side=length(along)>0.?normalize(vec2(-along.y,along.x)):vec2(0.);
 float px=(1.6+.9*lit+2.6*glow)*ratio+1.;
 gl_Position=a;
 gl_Position.xy+=side*across*px/viewport*a.w;
 gl_Position.z-=.01*a.w;
}`;

const linkFragment = `#version 300 es
precision highp float;
in vec3 tint;
in float across,lit,glow;
uniform vec3 accent;
uniform float dim,wake,strength;
out vec4 color;
void main(){
 float body=1.-smoothstep(.25,1.,abs(across));
 float rest=mix(.62,.05,dim);
 float a=body*mix(rest,mix(.62,.95,dim),lit)*smoothstep(.55,1.,wake);
 vec3 c=mix(tint,mix(accent,vec3(1.),glow),lit*max(dim,glow));
 a=min(1.,a*strength+body*glow*strength);
 color=vec4(c*a,a);
}`;

/** Markers arrive already projected: the picker and the painter share one set of screen positions. */
const starVertex = `#version 300 es
layout(location=0) in vec4 star;
layout(location=1) in vec4 look;
uniform vec2 viewport;
uniform float ratio;
out vec3 tint;
out float r,alpha,state,extent;
void main(){
 r=star.z;
 state=look.w;
 alpha=star.w;
 tint=look.rgb;
 extent=r+(state>.5?12.:7.);
 gl_Position=vec4(star.x*2.*ratio/viewport.x-1.,1.-star.y*2.*ratio/viewport.y,0.,1.);
 gl_PointSize=extent*2.*ratio;
}`;

const starFragment = `#version 300 es
precision highp float;
in vec3 tint;
in float r,alpha,state,extent;
uniform vec3 ink,ground;
uniform float ratio;
out vec4 color;
void main(){
 vec2 p=(gl_PointCoord-.5)*2.*extent;
 float px=.75/ratio;
 float d=(abs(p.x)/.75+abs(p.y)-r)*.6;
 float len=length(p);
 float shape=1.-smoothstep(-px,px,d);
 float rim=1.-smoothstep(-px,px,abs(d+.6)-.6);
 float core=1.-smoothstep(-px,px,len-min(1.4,r*.4));
 float ring=state>1.5?1.-smoothstep(-px,px,abs(len-r-4.)-.6):0.;
 float fall=max(0.,1.-len/extent);
 float halo=fall*fall*(state>.5?.6:.3);
 vec3 fill=mix(ground,tint,r>5.5?.85:.18);
 vec3 c=mix(mix(fill,tint,rim),mix(ink,ground,r>5.5?.8:0.),core);
 float solid=max(shape,ring);
 vec3 mixed=mix(c,ink,ring*(1.-shape));
 float a=solid+halo*(1.-solid);
 color=vec4(mixed*solid+tint*halo*(1.-solid),a)*alpha;
}`;

type Uniform =
  | "center"
  | "rotation"
  | "scale"
  | "viewport"
  | "ink"
  | "ground"
  | "accent"
  | "focus"
  | "dim"
  | "wake"
  | "pulse"
  | "chosen"
  | "ratio"
  | "strength";

interface Pass {
  program: WebGLProgram;
  vao: WebGLVertexArrayObject;
  at: Record<Uniform, WebGLUniformLocation | null>;
}

type Rgb = readonly [number, number, number];

/** Floats per marker: screen position, radius, opacity, tone, state. */
const markerFloats = 8;

let geometry: ReturnType<typeof cortexMesh> | undefined;

/** Everything WebGL draws: the cortex, the links arcing over it and the page markers. */
export class GraphGl {
  readonly canvas = document.createElement("canvas");
  private gl: WebGL2RenderingContext;
  private mesh = (geometry ??= cortexMesh());
  private cortex: Pass;
  private links: Pass;
  private stars: Pass;
  private colours: WebGLBuffer;
  private linkData: WebGLBuffer;
  private starData: WebGLBuffer;
  private markers = new Float32Array(0);
  private linkIndices: WebGLBuffer;
  private linkLength = 0;
  private index = new Map<string, number>();
  private tones = new Map<string | null, Rgb>();
  constructor() {
    // Emulated on the CPU, multisampling would double the cost of a frame.
    const gl = this.canvas.getContext("webgl2", { antialias: gpuAvailable() });

    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.canvas.dataset.graphCortex = "";
    this.cortex = this.pass(cortexVertex, cortexFragment);
    this.buffer(gl.ARRAY_BUFFER, this.mesh.points);
    this.attributes([4, 3]);
    this.buffer(gl.ELEMENT_ARRAY_BUFFER, this.mesh.indices);
    this.colours = this.buffer(gl.ARRAY_BUFFER);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);

    this.links = this.pass(linkVertex, linkFragment);
    this.linkData = this.buffer(gl.ARRAY_BUFFER);
    this.linkIndices = this.buffer(gl.ELEMENT_ARRAY_BUFFER);
    this.attributes(ribbon);

    this.stars = this.pass(starVertex, starFragment);
    this.starData = this.buffer(gl.ARRAY_BUFFER);
    this.attributes([4, 4]);

    gl.enable(gl.CULL_FACE);
    gl.frontFace(gl.CW);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  }

  /** Uploads what only changes with the data or the filters. */
  setScene(
    stars: Star[],
    hubs: Star[],
    links: [Star, Star][],
    colours: { tone: (n: Star) => string; accent: string; ink: string; ground: string },
  ) {
    const gl = this.gl;
    const rgb = colourReader();
    this.canvas.hidden = !stars.length;
    this.index = new Map(stars.map((n, i) => [n.id, i]));
    this.tones = new Map(hubs.map((n) => [n.collection, rgb(colours.tone(n))]));
    this.markers = new Float32Array(stars.length * markerFloats);

    const [accent, ink, ground] = [rgb(colours.accent), rgb(colours.ink), rgb(colours.ground)];

    for (const { program, at } of [this.cortex, this.links, this.stars]) {
      gl.useProgram(program);
      gl.uniform3fv(at.accent, accent);
      gl.uniform3fv(at.ink, ink);
      gl.uniform3fv(at.ground, ground);
    }

    const { vertices, indices } = this.ribbons(links);
    this.linkLength = indices.length;
    gl.bindVertexArray(this.links.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.linkData);
    gl.bufferData(gl.ARRAY_BUFFER, vertices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, this.linkIndices);
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indices, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colours);
    gl.bufferData(gl.ARRAY_BUFFER, this.territories(hubs), gl.STATIC_DRAW);
  }

  draw(stars: Star[], frame: Frame) {
    const { gl, canvas } = this;
    const { pose, width, height, scale, ratio, focus, coarse } = frame;

    if (canvas.hidden) return;
    const w = Math.max(1, Math.round(width * ratio));
    const h = Math.max(1, Math.round(height * ratio));

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      gl.viewport(0, 0, w, h);
    }

    // Opaque first: markers and links then test against, but never write, the cortex's depth.
    gl.depthMask(true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    const active = frame.active ? (this.index.get(frame.active.id) ?? -1) : -1;

    const bind = ({ program, vao, at }: Pass) => {
      gl.useProgram(program);
      gl.bindVertexArray(vao);
      gl.uniform3f(at.center, pose.x, pose.y, pose.z);
      gl.uniform4f(
        at.rotation,
        Math.cos(pose.yaw),
        Math.sin(pose.yaw),
        Math.cos(pose.pitch),
        Math.sin(pose.pitch),
      );
      gl.uniform2f(at.scale, (2 * scale) / width, (-2 * scale) / height);
      gl.uniform2f(at.viewport, w, h);
      gl.uniform3f(at.focus, focus.x, focus.y, focus.z);
      gl.uniform1f(at.dim, frame.dim);
      gl.uniform1f(at.wake, frame.wake);
      gl.uniform1f(at.pulse, frame.pulse);
      gl.uniform1f(at.chosen, active);
      gl.uniform1f(at.ratio, ratio);
    };

    bind(this.cortex);
    gl.enable(gl.DEPTH_TEST);
    gl.disable(gl.BLEND);
    gl.depthFunc(gl.LEQUAL);
    gl.drawElements(
      gl.TRIANGLES,
      coarse ? this.mesh.coarse : this.mesh.full,
      gl.UNSIGNED_SHORT,
      coarse ? this.mesh.full * 2 : 0,
    );

    gl.depthMask(false);
    gl.enable(gl.BLEND);
    gl.disable(gl.CULL_FACE);

    if (this.linkLength) {
      bind(this.links);
      gl.uniform1f(this.links.at.strength, 1);
      gl.drawElements(gl.TRIANGLES, this.linkLength, gl.UNSIGNED_INT, 0);

      // A chosen page's links stay traceable, faintly, where they pass behind the cortex.
      if (active >= 0) {
        gl.depthFunc(gl.GREATER);
        gl.uniform1f(this.links.at.strength, 0.28);
        gl.drawElements(gl.TRIANGLES, this.linkLength, gl.UNSIGNED_INT, 0);
      }
    }

    bind(this.stars);
    gl.disable(gl.DEPTH_TEST);

    for (const [i, n] of stars.entries())
      this.markers.set([n.sx, n.sy, n.size, n.alpha, ...this.tone(n), n.state], i * markerFloats);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.starData);
    gl.bufferData(gl.ARRAY_BUFFER, this.markers, gl.DYNAMIC_DRAW);
    gl.drawArrays(gl.POINTS, 0, stars.length);
    gl.enable(gl.CULL_FACE);
  }

  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.remove();
  }

  private tone(n: Star): Rgb {
    return this.tones.get(n.collection) ?? [1, 1, 1];
  }

  private ribbons(links: [Star, Star][]) {
    // Smooth to the eye; only a crowd too dense to follow gets by with fewer.
    const steps = links.length > 4000 ? 12 : 24;
    const vertices = new Float32Array(links.length * (steps + 1) * 2 * ribbonFloats);
    const indices = new Uint32Array(links.length * steps * 6);
    let offset = 0;
    let index = 0;

    for (const [a, b] of links) {
      const at = arc(a, b);
      const ends = [this.index.get(a.id) ?? -1, this.index.get(b.id) ?? -1];
      const [from, to] = [this.tone(a), this.tone(b)];

      for (let i = 0; i <= steps; i++) {
        const t = i / steps;
        const [p, before, after] = [at(t), at(t - 0.01), at(t + 0.01)];
        const ahead = [after.x - before.x, after.y - before.y, after.z - before.z];
        const tone = from.map((channel, k) => channel + ((to[k] ?? 0) - channel) * t);
        const first = offset / ribbonFloats;

        for (const side of [-1, 1]) {
          vertices.set([p.x, p.y, p.z, t, ...ahead, side, ...tone, ...ends], offset);
          offset += ribbonFloats;
        }

        if (i < steps) {
          indices.set([first, first + 1, first + 2, first + 2, first + 1, first + 3], index);
          index += 6;
        }
      }
    }

    return { vertices, indices };
  }

  /** One colour per vertex: collections blend into their neighbours like watercolour. */
  private territories(hubs: Star[]) {
    const { points } = this.mesh;
    const anchors = hubs.map((n) => ({ x: n.x, y: n.y, z: n.z, tone: this.tone(n) }));
    const data = new Float32Array((points.length / stride) * 3);

    for (let i = 0, o = 0; i < points.length; i += stride, o += 3) {
      const x = points[i] ?? 0;
      const y = points[i + 1] ?? 0;
      const z = points[i + 2] ?? 0;
      let [sum, r, g, b] = [0, 0, 0, 0];

      for (const anchor of anchors) {
        const d = 0.045 + (anchor.x - x) ** 2 + (anchor.y - y) ** 2 + (anchor.z - z) ** 2;
        const weight = 1 / (d * d * d);
        sum += weight;
        r += anchor.tone[0] * weight;
        g += anchor.tone[1] * weight;
        b += anchor.tone[2] * weight;
      }

      data[o] = r / sum;
      data[o + 1] = g / sum;
      data[o + 2] = b / sum;
    }

    return data;
  }

  private pass(vertex: string, fragment: string): Pass {
    const gl = this.gl;
    const program = gl.createProgram();

    for (const [kind, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(kind);

      if (!shader) throw new Error("Cannot allocate shader");
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }

    gl.linkProgram(program);

    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error(gl.getProgramInfoLog(program) ?? "Shader failed");

    const vao = gl.createVertexArray();
    gl.bindVertexArray(vao);

    const find = (name: Uniform) => gl.getUniformLocation(program, name);

    return {
      program,
      vao,
      at: {
        center: find("center"),
        rotation: find("rotation"),
        scale: find("scale"),
        viewport: find("viewport"),
        ink: find("ink"),
        ground: find("ground"),
        accent: find("accent"),
        focus: find("focus"),
        dim: find("dim"),
        wake: find("wake"),
        pulse: find("pulse"),
        chosen: find("chosen"),
        ratio: find("ratio"),
        strength: find("strength"),
      },
    };
  }

  private buffer(target: number, data?: AllowSharedBufferSource) {
    const buffer = this.gl.createBuffer();
    this.gl.bindBuffer(target, buffer);

    if (data) this.gl.bufferData(target, data, this.gl.STATIC_DRAW);

    return buffer;
  }

  /** Describes the bound buffer as consecutive float vectors. */
  private attributes(sizes: number[]) {
    const gl = this.gl;
    const bytes = sizes.reduce((sum, size) => sum + size * 4, 0);
    let offset = 0;

    for (const [location, size] of sizes.entries()) {
      gl.enableVertexAttribArray(location);
      gl.vertexAttribPointer(location, size, gl.FLOAT, false, bytes, offset);
      offset += size * 4;
    }
  }
}

/** Resolves any CSS colour, including `color-mix()`, to 0–1 channels. */
function colourReader() {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 1;
  const probe = canvas.getContext("2d", { willReadFrequently: true });
  const seen = new Map<string, Rgb>();

  return (css: string): Rgb => {
    const known = seen.get(css);

    if (known) return known;

    if (!probe) return [1, 1, 1];
    probe.fillStyle = css;
    probe.fillRect(0, 0, 1, 1);
    const [r = 255, g = 255, b = 255] = probe.getImageData(0, 0, 1, 1).data;
    const colour: Rgb = [r / 255, g / 255, b / 255];
    seen.set(css, colour);

    return colour;
  };
}
