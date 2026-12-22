import type { Star } from "./constellation.ts";

type Point = { x: number; y: number; z: number };

type Camera = Point & { yaw: number; pitch: number; zoom: number };

const { sin, cos } = Math;

// Surface coordinates run from the medial fissure outwards on either hemisphere.
export function surface(side: number, u: number, v: number, z: number) {
  const x = side * (0.018 + 0.52 * (Math.sqrt(Math.max(0, 1 - v * v)) + u) * (1 + 0.09 * v));
  const y = 1.04 * v;
  const a = x * 12 + 1.6 * sin(8 * y + z * 2) + 0.55 * cos(19 * y - 4 * x) + z * 3;
  const b = y * 11 + 1.25 * cos(8 * x + z * 3) + 0.5 * sin(16 * x + 6 * y) + z * 4;
  const fold = sin(a) * 0.72 + cos(b) + 0.5 * sin(a + b + z * 4);
  const ridge = 1 - Math.exp(-fold * fold * 10);
  const factor = 0.895 + 0.11 * ridge + 0.022 * sin((5 * a) / 3 + b);

  return {
    x: (x * 0.91 + y * 0.415) * factor,
    y: (y * 0.91 - x * 0.415) * factor,
    z: (z * 0.62 - 0.1 * v + 0.042 * cos(5 * x)) * factor,
    ridge,
  };
}

const vertex = `#version 300 es
layout(location=0) in vec4 point;
layout(location=1) in vec3 normal;
layout(location=2) in vec3 tone;
uniform vec3 center;
uniform vec4 rotation;
uniform vec2 scale;
out vec3 N, P, tint;
out float relief;
vec3 rotate(vec3 p){
 float d=p.z*rotation.x-p.x*rotation.y;
 return vec3(p.x*rotation.x+p.z*rotation.y,p.y*rotation.z-d*rotation.w,p.y*rotation.w+d*rotation.z);
}
void main(){
 P=point.xyz;
 vec3 q=rotate(P-center);
 gl_Position=vec4(q.xy*scale,-q.z*.22,1.-q.z/3.8);
 N=rotate(normal);
 tint=tone;
 relief=point.w;
}`;

const fragment = `#version 300 es
precision highp float;
in vec3 N,P,tint;
in float relief;
uniform vec3 ink,ground;
out vec4 color;
void main(){
 vec3 n=normalize(N);
 float light=max(0.,dot(n,normalize(vec3(-.5,-.7,.7))));
 float edge=pow(1.-abs(n.z),2.5);
 float h=47.*P.y+8.*sin(3.*P.x+P.z)+9.*P.z+2.*sin(9.*P.x+P.y*4.);
 float fiber=1.-smoothstep(.0,max(.055,fwidth(h)*.72),abs(fract(h)-.5));
 float spec=pow(max(0.,dot(n,normalize(vec3(-.27,-.34,1.)))),18.);
 vec3 base=mix(ground,tint,.07+.29*light+.23*edge);
 base+=tint*fiber*(.14+.25*light)+ink*(.26*spec+.12*edge);
 color=vec4(mix(ground,base,.28+.72*relief),1.);
}`;

function mesh() {
  const points: number[] = [],
    indices: number[] = [],
    coarse: number[] = [];

  const rows = 112,
    cols = 176;

  for (const side of [-1, 1]) {
    function sample(i: number, j: number) {
      const a = (i / rows) * Math.PI,
        b = (j / cols) * Math.PI * 2;

      return surface(side, sin(a) * cos(b), cos(a), sin(a) * sin(b));
    }

    for (let i = 0; i <= rows; i++)
      for (let j = 0; j <= cols; j++) {
        const p = sample(i, j),
          r = sample(i + 0.1, j),
          s = sample(i, j + 0.1);

        const ax = r.x - p.x,
          ay = r.y - p.y,
          az = r.z - p.z,
          bx = s.x - p.x,
          by = s.y - p.y,
          bz = s.z - p.z;

        const nx = ay * bz - az * by,
          ny = az * bx - ax * bz,
          nz = ax * by - ay * bx;

        const len = -side / (Math.hypot(nx, ny, nz) || 1);
        const index = points.length / 7;
        points.push(p.x, p.y, p.z, p.ridge, nx * len, ny * len, nz * len);

        if (i && j && i % 2 === 0 && j % 2 === 0) {
          const top = index - 2 * (cols + 1);

          if (side === 1) coarse.push(top - 2, top, index, index, index - 2, top - 2);
          else coarse.push(top - 2, index, top, index, top - 2, index - 2);
        }

        if (i && j) {
          const prev = index - cols - 1;

          if (side === 1) indices.push(prev - 1, prev, index, index, index - 1, prev - 1);
          else indices.push(prev - 1, index, prev, index, prev - 1, index - 1);
        }
      }
  }

  return {
    points: new Float32Array(points),
    indices: new Uint16Array([...indices, ...coarse]),
    full: indices.length,
    coarse: coarse.length,
  };
}

const geometry = mesh();

export class Cortex {
  readonly canvas = document.createElement("canvas");
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private colors: WebGLBuffer;
  constructor() {
    const gl = this.canvas.getContext("webgl2", { antialias: false, alpha: true });

    if (!gl) throw new Error("WebGL2 unavailable");
    this.gl = gl;
    this.canvas.style.cssText =
      "position:absolute;inset:0;width:100%;height:100%;pointer-events:none";
    const program = gl.createProgram();
    this.program = program;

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
    gl.useProgram(program);
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.CULL_FACE);
    gl.frontFace(gl.CW);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, geometry.points, gl.STATIC_DRAW);
    gl.vertexAttribPointer(0, 4, gl.FLOAT, false, 28, 0);
    gl.vertexAttribPointer(1, 3, gl.FLOAT, false, 28, 16);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, geometry.indices, gl.STATIC_DRAW);
    this.colors = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.colors);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, 0, 0);

    for (let i = 0; i < 3; i++) gl.enableVertexAttribArray(i);
  }
  paint(hubs: Star[], tone: (n: Star) => string, ink: string, ground: string) {
    const gl = this.gl;
    const probe = document.createElement("canvas").getContext("2d");

    if (!probe) return;

    function rgb(css: string) {
      if (!probe) return [0, 0, 0];
      probe.fillStyle = css;
      probe.fillRect(0, 0, 1, 1);

      return Array.from(probe.getImageData(0, 0, 1, 1).data.slice(0, 3), (v) => v / 255);
    }

    gl.uniform3fv(this.location("ink"), rgb(ink));
    gl.uniform3fv(this.location("ground"), rgb(ground));
    const anchors = hubs.map((n) => ({ ...n, color: rgb(tone(n)) }));
    const data = new Float32Array((geometry.points.length / 7) * 3);

    for (let i = 0; i < geometry.points.length; i += 7) {
      const x = geometry.points[i] ?? 0,
        y = geometry.points[i + 1] ?? 0,
        z = geometry.points[i + 2] ?? 0;

      let sum = 0,
        r = 0,
        g = 0,
        b = 0;

      for (const n of anchors) {
        const weight = 1 / (0.045 + (n.x - x) ** 2 + (n.y - y) ** 2 + (n.z - z) ** 2) ** 3;
        sum += weight;
        r += (n.color[0] ?? 0) * weight;
        g += (n.color[1] ?? 0) * weight;
        b += (n.color[2] ?? 0) * weight;
      }

      if (sum) data.set([r / sum, g / sum, b / sum], (i / 7) * 3);
    }

    gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
    this.canvas.hidden = !anchors.length;
  }
  private location(name: string) {
    return this.gl.getUniformLocation(this.program, name);
  }
  draw(p: Camera, w: number, h: number, scale: number, preview: boolean) {
    if (!w || !h || this.canvas.hidden) return;

    const gl = this.gl,
      ratio = preview ? 0.66 : Math.min(devicePixelRatio, 1.5);

    if (
      this.canvas.width !== Math.floor(w * ratio) ||
      this.canvas.height !== Math.floor(h * ratio)
    ) {
      this.canvas.width = w * ratio;
      this.canvas.height = h * ratio;
      gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    }

    gl.uniform3f(this.location("center"), p.x, p.y, p.z);
    gl.uniform4f(this.location("rotation"), cos(p.yaw), sin(p.yaw), cos(p.pitch), sin(p.pitch));
    gl.uniform2f(this.location("scale"), (2 * scale) / w, (-2 * scale) / h);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.drawElements(
      gl.TRIANGLES,
      preview ? geometry.coarse : geometry.full,
      gl.UNSIGNED_SHORT,
      preview ? geometry.full * 2 : 0,
    );
  }
  dispose() {
    this.gl.getExtension("WEBGL_lose_context")?.loseContext();
    this.canvas.remove();
  }
}
