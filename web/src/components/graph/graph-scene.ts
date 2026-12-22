import { Cortex } from "./cortex.ts";
import { constellation, pick, type Star } from "./constellation.ts";
import { orbit } from "./orbit.ts";
import { adjacency, reducedMotion, type GraphViewProps } from "./graph-view.ts";

interface Events {
  onFail: () => void;
  onNodeClick: (id: string) => void;
  onBackgroundClick: () => void;
}

const home = { yaw: -0.2, pitch: 0.13, zoom: 1, x: 0, y: 0, z: 0 };

const nearest = (from: number, to: number) =>
  from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

export class GraphScene {
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private abort = new AbortController();
  private observer: IntersectionObserver;
  private shown = true;
  private width = 0;
  private height = 0;
  private frame = 0;
  private pose = { ...home, yaw: -0.48, zoom: 0.78 };
  private flight?: { from: typeof home; to: typeof home; start: number };
  private stars: Star[] = [];
  private byId = new Map<string, Star>();
  private links: [Star, Star][] = [];
  private neighbours = new Map<string, Set<string>>();
  private visible: ReadonlySet<string> = new Set();
  private selected?: string;
  private mouse?: { x: number; y: number };
  private palette = new Map<string, string>();
  private accent = "";
  private ink = "";
  private ground = "";
  private cortex = new Cortex();
  private hubs: Star[] = [];
  private moving = true;
  private lastMove = -Infinity;
  private settle?: number;
  private names = new Map<string | null, string>();
  constructor(host: HTMLElement, events: Events) {
    const canvas = this.canvas;
    const ctx = canvas.getContext("2d");

    if (!ctx) throw new Error("Canvas unavailable");
    this.ctx = ctx;
    canvas.tabIndex = 0;
    canvas.setAttribute(
      "aria-label",
      "3D graph. Arrow keys rotate, plus and minus zoom, Home resets. Find a page with search.",
    );
    host.before(this.cortex.canvas);
    host.append(canvas);
    canvas.style.position = "relative";
    const { signal } = this.abort;
    this.cortex.canvas.addEventListener("webglcontextlost", events.onFail, { signal });
    orbit(
      canvas,
      {
        rotate: (x, y) => {
          this.flight = undefined;
          this.moving = true;
          this.pose.yaw += x;
          this.pose.pitch += y;
          this.invalidate();
        },
        zoom: (f) => this.zoomBy(f),
        reset: () => this.fit(),
        hover: (e) => {
          this.mouse = e ? { x: e.offsetX, y: e.offsetY } : undefined;
          this.invalidate();
        },
        click: (e) => {
          const node = pick(this.stars, e.offsetX, e.offsetY, e.pointerType === "touch" ? 22 : 11);

          if (node) events.onNodeClick(node.id);
          else events.onBackgroundClick();
        },
      },
      signal,
    );
    document.addEventListener("visibilitychange", this.invalidate, { signal });
    this.observer = new IntersectionObserver(([entry]) => {
      this.shown = !!entry?.isIntersecting;
      this.invalidate();
    });
    this.observer.observe(canvas);
  }
  dispose() {
    clearTimeout(this.settle);
    this.abort.abort();
    this.observer.disconnect();
    cancelAnimationFrame(this.frame);
    this.cortex.dispose();
    this.canvas.remove();
  }
  resize(w: number, h: number) {
    this.moving = true;
    this.width = w;
    this.height = h;
    const ratio = Math.min(devicePixelRatio, 2);
    this.canvas.width = w * ratio;
    this.canvas.height = h * ratio;
    this.canvas.style.width = w + "px";
    this.canvas.style.height = h + "px";
    this.ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    this.invalidate();
  }
  setPalette(palette: Map<string, string>, accent: string) {
    this.palette = palette;
    this.accent = accent;
    const style = getComputedStyle(this.canvas);
    this.ink = style.color;
    this.ground = style.getPropertyValue("--background").trim();
    this.invalidate();
  }
  setGraph(
    nodes: GraphViewProps["nodes"],
    edges: GraphViewProps["edges"],
    names: Map<string | null, string>,
  ) {
    this.names = names;
    this.byId = new Map(constellation(nodes).map((n) => [n.id, n]));
    this.links = [];

    for (const edge of edges) {
      const a = this.byId.get(edge.source),
        b = this.byId.get(edge.target);

      if (a && b) this.links.push([a, b]);
    }

    this.neighbours = adjacency(edges);
    this.setVisible(this.visible);
  }
  setVisible(ids: ReadonlySet<string>) {
    this.visible = ids;
    this.stars = [...this.byId.values()].filter((n) => ids.has(n.id));
    this.hubs = [
      ...new Map(
        this.stars.toSorted((a, b) => a.linkCount - b.linkCount).map((n) => [n.collection, n]),
      ).values(),
    ];
    this.cortex.paint(this.hubs, (n) => this.tone(n), this.ink, this.ground);
    this.moving = true;
    this.invalidate();
  }
  setSelected(id?: string) {
    if (this.selected && !id) this.fit();
    this.selected = id;
    this.invalidate();
  }
  frameInitial(id?: string) {
    if (id) this.flyTo(id);
    else this.fit();
  }
  flyTo(id: string) {
    const n = this.byId.get(id);

    if (!n) return;

    // Turn the chosen region towards the viewer along the shortest arc.
    const yaw = nearest(this.pose.yaw, Math.atan2(-n.x, n.z));
    const pitch = nearest(this.pose.pitch, Math.atan2(n.y, Math.hypot(n.x, n.z)));
    this.move({ yaw, pitch, x: n.x, y: n.y, z: n.z, zoom: 1.55 });
  }
  fit() {
    this.move({
      ...home,
      yaw: nearest(this.pose.yaw, home.yaw),
      pitch: nearest(this.pose.pitch, home.pitch),
    });
  }
  zoomBy(f: number) {
    this.flight = undefined;
    this.moving = true;
    this.pose.zoom = Math.max(0.45, Math.min(6, this.pose.zoom * f));
    this.invalidate();
  }
  private move(to: typeof home) {
    this.flight = { from: { ...this.pose }, to, start: performance.now() };
    this.invalidate();
  }
  private invalidate = () => {
    if (!this.shown || document.hidden) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;

      return;
    }

    if (!this.frame) this.frame = requestAnimationFrame(this.draw);
  };
  private draw = (now: number) => {
    this.frame = 0;

    if (this.flight) {
      this.moving = true;
      const { from, to, start } = this.flight;
      const t = reducedMotion() ? 1 : Math.max(0, Math.min(1, (now - start) / 650));
      const u = t * t * (3 - 2 * t);

      for (const key of ["yaw", "pitch", "zoom", "x", "y", "z"] as const)
        this.pose[key] = from[key] + (to[key] - from[key]) * u;

      if (t === 1) this.flight = undefined;
      else this.invalidate();
    }

    const { width: w, height: h, ctx: c, pose: p } = this;
    c.clearRect(0, 0, w, h);
    const scale = Math.min(w * 0.42, h * 0.385) * p.zoom;

    if (this.moving) {
      const elapsed = now - this.lastMove;
      this.lastMove = now;
      const preview = elapsed > 24 && elapsed < 350;
      clearTimeout(this.settle);
      this.cortex.draw(p, w, h, scale, preview);

      if (preview)
        this.settle = window.setTimeout(() => {
          this.lastMove = -Infinity;
          this.moving = true;
          this.invalidate();
        }, 180);

      this.moving = false;
    }

    const cy = Math.cos(p.yaw),
      sy = Math.sin(p.yaw),
      cp = Math.cos(p.pitch),
      sp = Math.sin(p.pitch);

    for (const n of this.stars) {
      const x = n.x - p.x,
        y = n.y - p.y,
        z = n.z - p.z;

      const d = z * cy - x * sy;
      n.depth = y * sp + d * cp;
      const perspective = 3.8 / (3.8 - n.depth);
      n.sx = w / 2 + (x * cy + z * sy) * scale * perspective;
      n.sy = h / 2 + (y * cp - d * sp) * scale * perspective;
      n.size = Math.max(
        2.4,
        (2.3 + Math.sqrt(n.linkCount) * 1.65) *
          perspective *
          Math.sqrt(p.zoom) *
          Math.min(1, w / 480),
      );
    }

    this.stars.sort((a, b) => a.depth - b.depth);
    const hover = this.mouse && pick(this.stars, this.mouse.x, this.mouse.y, 11);
    this.canvas.classList.toggle("clickable", !!hover);
    const active = hover?.id ?? this.selected;
    this.cortex.canvas.style.opacity = active ? ".32" : "1";
    const near = active ? this.neighbours.get(active) : undefined;

    for (const [a, b] of this.links) {
      if (!this.visible.has(a.id) || !this.visible.has(b.id)) continue;
      const lit = active === a.id || active === b.id;
      const local = a.collection === b.collection;
      c.globalAlpha = lit ? 0.87 : active ? 0.055 : local ? 0.51 : 0.29;
      c.lineWidth = lit ? 1.65 : 1;
      c.strokeStyle = lit ? this.accent : local ? this.tone(a) : this.ink;
      c.beginPath();
      c.moveTo(a.sx, a.sy);

      const dx = b.sx - a.sx,
        dy = b.sy - a.sy;

      c.quadraticCurveTo((a.sx + b.sx) / 2 + dy * 0.22, (a.sy + b.sy) / 2 - dx * 0.22, b.sx, b.sy);
      c.stroke();
    }

    for (const n of this.stars) {
      const { sx: x, sy: y, size: r } = n;

      if (x < -r || y < -r || x > w + r || y > h + r) continue;
      const lit = active === n.id;
      c.globalAlpha =
        lit || near?.has(n.id)
          ? 1
          : active
            ? 0.23
            : Math.min(1, Math.max(0.4, 0.83 + n.depth * 0.42));
      const tone = this.tone(n);
      c.beginPath();
      c.moveTo(x, y - r);
      c.lineTo(x + r * 0.75, y);
      c.lineTo(x, y + r);
      c.lineTo(x - r * 0.75, y);
      c.closePath();
      c.fillStyle = n.linkCount > 4 ? tone : this.ground;
      c.fill();
      c.strokeStyle = tone;
      c.lineWidth = 1.1;
      c.stroke();
      c.fillStyle = this.ink;
      c.fillRect(x - 1, y - 1, 2, 2);
      c.lineWidth = 1;

      if (lit || n.linkCount >= 7) {
        c.strokeStyle = lit ? this.ink : tone;
        c.globalAlpha *= lit ? 1 : 0.42;
        c.beginPath();
        c.arc(x, y, r + 4, 0, Math.PI * 2);
        c.stroke();
      }
    }

    c.globalAlpha = 1;
    this.labels(active);
  };
  private tone(n: Star) {
    return this.palette.get(n.collection ?? "") || this.accent;
  }
  private labels(active?: string) {
    const { ctx: c, width: w, height: h } = this;

    const used = [
      { x: 0, y: 0, width: 130, height: 64 },
      { x: w - 70, y: h - 165, width: 70, height: 165 },
    ];

    if (!active && w < 560) return;
    const targets = active ? [this.byId.get(active)] : this.hubs;

    const seen = new Set<string | null>();
    c.textBaseline = "middle";
    c.font = (active ? "600 13px " : "500 12px ") + getComputedStyle(this.canvas).fontFamily;

    for (const n of targets) {
      if (used.length >= (w < 480 ? 5 : 8)) break;

      if (!n || seen.has(n.collection)) continue;

      if (n.sx < 0 || n.sy < 0 || n.sx > w || n.sy > h) continue;
      const count = this.neighbours.get(n.id)?.size ?? 0;
      const suffix = active ? `  ·  ${count} ${count === 1 ? "link" : "links"}` : "";
      let title = active ? n.title : (this.names.get(n.collection) ?? n.title);
      const max = Math.min(w - 32, active ? 340 : Math.min(140, w * 0.17));

      while (title.length > 1 && c.measureText(title + suffix).width > max)
        title = title.slice(0, -2) + "…";

      const label = title + suffix,
        width = c.measureText(label).width + 16,
        height = 26;

      const left = n.sx < w / 2;

      const x = active
        ? Math.max(6, Math.min(w - width - 6, n.sx - width / 2))
        : left
          ? 12
          : w - width - 12;

      const anchor = left ? x + width : x;

      if (!active && Math.abs(anchor - n.sx) < 12) continue;

      for (const y of [
        n.sy + n.size + 7,
        n.sy - n.size - height - 7,
        n.sy + n.size + 30,
        n.sy - n.size - height - 30,
        n.sy + n.size + 56,
        n.sy - n.size - height - 56,
        n.sy + n.size + 82,
        n.sy - n.size - height - 82,
        ...(active ? [68, h - 70] : []),
      ]) {
        if (
          y < 5 ||
          y + height > h - 39 ||
          used.some(
            (b) => x < b.x + b.width && x + width > b.x && y < b.y + b.height && y + height > b.y,
          )
        )
          continue;

        if (
          !active &&
          this.stars.some(
            (s) =>
              Math.abs(s.sx - x - width / 2) < width / 2 + s.size &&
              Math.abs(s.sy - y - height / 2) < height / 2 + s.size,
          )
        )
          continue;

        if (!active || Math.abs(y + height / 2 - n.sy) > n.size + 25) {
          c.strokeStyle = this.tone(n);
          c.globalAlpha = 0.6;
          c.beginPath();
          c.moveTo(n.sx, n.sy);

          if (!active) c.lineTo(anchor + (left ? 16 : -16), y + height / 2);
          c.lineTo(active ? n.sx : anchor, y + height / 2);
          c.stroke();
        }

        c.fillStyle = this.ground;
        c.globalAlpha = active ? 0.98 : 0.6;
        c.beginPath();
        c.roundRect(x, y, width, height, 7);
        c.fill();
        c.globalAlpha = 1;
        c.fillStyle = active ? this.ink : this.tone(n);
        c.fillText(label, x + 8, y + height / 2);
        used.push({ x, y, width, height });
        seen.add(n.collection);
        break;
      }
    }
  }
}
