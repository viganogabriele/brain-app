import {
  constellation,
  horizon,
  pick,
  project,
  shifted,
  turned,
  type Star,
} from "./constellation.ts";
import { GraphGl, type Pose } from "./graph-gl.ts";
import { adjacency, gpuAvailable, reducedMotion, type GraphViewProps } from "./graph-view.ts";
import { glide, orbit } from "./orbit.ts";
import { Pace } from "./pace.ts";

interface Events {
  onFail: () => void;
  onNodeClick: (id: string) => void;
  onBackgroundClick: () => void;
}

interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

const home: Pose = { yaw: -0.2, pitch: 0.13, zoom: 1, x: 0, y: 0, z: 0 };
const poseKeys = ["yaw", "pitch", "zoom", "x", "y", "z"] as const;
const steepest = 1.35;
const wakeTime = 1100;
const pulseTime = 950;
const labelHeight = 26;

/** Space the page's own controls take: the 2D/3D switch on the left, zoom buttons on the right. */
const controls = { top: 64, zoom: 170, hint: 44 };

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));
const smooth = (t: number) => t * t * (3 - 2 * t);

/** The angle equal to `to` that is the shortest turn away from `from`. */
const nearest = (from: number, to: number) =>
  from + Math.atan2(Math.sin(to - from), Math.cos(to - from));

const overlaps = (a: Box, b: Box) =>
  a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;

/**
 * Camera, gestures and labels of the 3D graph. Draws only while something moves: at rest, and while the
 * pointer crosses empty cortex, there is no work at all.
 */
export class GraphScene {
  private canvas = document.createElement("canvas");
  private ctx: CanvasRenderingContext2D;
  private gl = new GraphGl();
  private gpu = gpuAvailable();
  private abort = new AbortController();
  private observer: IntersectionObserver;
  private shown = true;
  private width = 0;
  private height = 0;
  private frame = 0;
  private lastFrame = 0;
  private dirty = false;
  /** Whether the picture on screen is a coarse one. */
  private sketched = false;

  private pose: Pose = { ...home, yaw: -0.62, zoom: 0.8 };
  private flight?: { from: Pose; to: Pose; start: number; duration: number };
  private spin = { x: 0, y: 0 };
  private wakeStart?: number;

  private stars: Star[] = [];
  private byId = new Map<string, Star>();
  private links: [Star, Star][] = [];
  private neighbours = new Map<string, Set<string>>();
  private visible: ReadonlySet<string> = new Set();
  private groups: Star[][] = [];
  private names = new Map<string | null, string>();
  private stale = true;

  private selected?: string;
  private hovered?: string;
  /** Stays on the last active page while the dimming around it fades out. */
  private lit?: Star;
  private focus = { x: 0, y: 0, z: 0 };
  private dim = 0;
  private pulse?: { start: number; end: number };

  private pace = new Pace(!this.gpu);
  private settle?: number;

  private palette = new Map<string, string>();
  private colours = { accent: "", ink: "", ground: "", font: "" };

  constructor(host: HTMLElement, events: Events) {
    const { canvas } = this;
    const ctx = canvas.getContext("2d");

    if (!ctx) throw new Error("Canvas unavailable");
    this.ctx = ctx;
    canvas.tabIndex = 0;
    canvas.setAttribute("role", "application");
    canvas.setAttribute(
      "aria-label",
      "3D graph. Arrow keys rotate, with Shift they move, plus and minus zoom, Home resets. Find a page with search.",
    );
    host.before(this.gl.canvas);
    host.append(canvas);
    const { signal } = this.abort;
    this.gl.canvas.addEventListener("webglcontextlost", events.onFail, { signal });
    orbit(
      canvas,
      {
        grab: () => this.halt(),
        rotate: (x, y) => {
          this.halt();
          this.turn(x, y);
          this.invalidate();
        },
        fling: (x, y) => {
          this.halt();

          if (reducedMotion()) this.turn(x * glide, y * glide);
          else this.spin = { x, y };
          this.invalidate();
        },
        pan: (x, y) => {
          this.halt();
          this.shift(-x / this.scale, -y / this.scale);
          this.invalidate();
        },
        zoom: (factor, at) => {
          this.halt();
          const before = this.scale;
          this.pose.zoom = clamp(this.pose.zoom * factor, 0.45, 4);

          // What is under the pointer stays under it.
          if (at) {
            const grown = 1 / before - 1 / this.scale;
            this.shift((at.x - this.width / 2) * grown, (at.y - this.height / 2) * grown);
          }

          this.invalidate();
        },
        reset: () => this.fit(),
        hover: (e) => this.hover(e && pick(this.stars, e.offsetX, e.offsetY, 11)?.id),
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
    this.gl.dispose();
    this.canvas.remove();
  }

  resize(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.invalidate();
  }

  setPalette(palette: Map<string, string>, accent: string) {
    const style = getComputedStyle(this.canvas);
    this.palette = palette;
    this.colours = {
      accent,
      ink: style.color,
      ground: style.getPropertyValue("--background").trim(),
      font: style.fontFamily,
    };
    this.refresh();
  }

  setGraph(
    nodes: GraphViewProps["nodes"],
    edges: GraphViewProps["edges"],
    names: Map<string | null, string>,
  ) {
    this.names = names;
    this.byId = new Map(constellation(nodes).map((n) => [n.id, n]));
    this.links = edges.flatMap((edge): [Star, Star][] => {
      const a = this.byId.get(edge.source);
      const b = this.byId.get(edge.target);

      return a && b ? [[a, b]] : [];
    });
    this.neighbours = adjacency(edges);
    this.refresh();
  }

  setVisible(ids: ReadonlySet<string>) {
    this.visible = ids;
    this.refresh();
  }

  setSelected(id?: string) {
    if (this.selected && !id) this.fit();
    this.selected = id;
    this.hovered = undefined;
    this.canvas.classList.remove("clickable");
    this.activate(3);
  }

  frameInitial(id?: string) {
    if (id) this.flyTo(id);
    else this.fit();
  }

  /** Turns the page's region towards the viewer along the shortest arc. */
  flyTo(id: string) {
    const n = this.byId.get(id);

    if (!n) return;
    const { x, y, z } = n;
    this.move({
      x,
      y,
      z,
      yaw: nearest(this.pose.yaw, Math.atan2(-x, z)),
      pitch: clamp(Math.atan2(y, Math.hypot(x, z)), -steepest, steepest),
      zoom: 1.55,
    });
  }

  fit() {
    this.move({ ...home, yaw: nearest(this.pose.yaw, home.yaw) });
  }

  zoomBy(factor: number) {
    const target = this.flight?.to ?? this.pose;
    this.move({ ...target, zoom: clamp(target.zoom * factor, 0.45, 4) }, 260);
  }

  private halt() {
    this.flight = undefined;
    this.spin = { x: 0, y: 0 };
  }

  private turn(x: number, y: number) {
    // Up close the same angle sweeps much further across the screen.
    const ease = Math.max(1, this.pose.zoom);
    const next = turned(this.pose, x / ease, y / ease);
    this.pose.yaw = next.yaw;
    this.pose.pitch = clamp(next.pitch, -steepest, steepest);
  }

  private shift(x: number, y: number) {
    Object.assign(this.pose, shifted(this.pose, x, y));
  }

  /** Pixels per graph unit at the depth of the camera's target. */
  private get scale() {
    return Math.max(1, Math.min(this.width * 0.42, this.height * 0.385)) * this.pose.zoom;
  }

  private move(to: Pose, duration = 750) {
    this.halt();
    this.flight = { from: { ...this.pose }, to, start: performance.now(), duration };
    this.invalidate();
  }

  private hover(id?: string) {
    if (this.hovered === id) return;
    this.hovered = id;
    this.canvas.classList.toggle("clickable", !!id);
    this.activate(id && this.gpu ? 1 : 0);
  }

  private get active() {
    const id = this.hovered ?? this.selected;

    return id && this.visible.has(id) ? this.byId.get(id) : undefined;
  }

  /** Moves the light to the hovered or selected page and sends impulses along its links. */
  private activate(impulses: number) {
    const { active } = this;

    if (active) {
      const start = performance.now();
      this.pulse = this.neighbours.has(active.id)
        ? { start, end: start + pulseTime * impulses }
        : undefined;

      if (this.dim < 0.05) this.focus = { x: active.x, y: active.y, z: active.z };
    }

    if (active) this.lit = active;
    this.invalidate();
  }

  /** The data, filters or colours changed: upload them once, with the next frame. */
  private refresh() {
    this.stale = true;
    this.invalidate();
  }

  private upload() {
    this.stale = false;
    this.stars = [...this.byId.values()].filter((n) => this.visible.has(n.id));
    const lit = this.lit && this.visible.has(this.lit.id) ? this.byId.get(this.lit.id) : undefined;
    this.lit = this.active ?? lit;

    // `constellation` lists each collection together, its best connected page first.
    const groups = new Map<string | null, Star[]>();

    for (const n of this.stars) {
      const group = groups.get(n.collection);

      if (group) group.push(n);
      else groups.set(n.collection, [n]);
    }

    this.groups = [...groups.values()];
    this.gl.setScene(
      this.stars,
      this.groups.flatMap((group) => group.slice(0, 1)),
      this.links.filter(([a, b]) => this.visible.has(a.id) && this.visible.has(b.id)),
      { ...this.colours, tone: (n) => this.tone(n) },
    );
  }

  private invalidate = () => {
    // Still moving, even if a busy GPU holds the next frame back.
    clearTimeout(this.settle);
    this.dirty = true;
    this.request();
  };

  private request() {
    if (!this.shown || document.hidden) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
      this.pace.pause();
    } else if (!this.frame) this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = 0;
    const drawing = this.dirty && this.width > 0 && this.height > 0;
    this.pace.tick(now, drawing);

    clearTimeout(this.settle);

    if (!drawing) {
      // Counted from an idle frame: a long frame in the middle of a movement is not its end.
      if (this.pace.draft && this.sketched)
        this.settle = window.setTimeout(() => {
          this.pace.rest();
          this.invalidate();
        }, 180);

      return;
    }

    this.dirty = false;
    this.sketched = this.pace.draft;
    this.draw(now);
    // One frame more than was drawn, to learn what the last one cost.
    this.request();
  };

  /** Advances every animation to `now`; true while any is still running. */
  private advance(now: number, elapsed: number) {
    const still = reducedMotion();
    let running = false;

    if (this.flight) {
      const { from, to, start, duration } = this.flight;
      const t = still ? 1 : clamp((now - start) / duration, 0, 1);

      for (const key of poseKeys) this.pose[key] = from[key] + (to[key] - from[key]) * smooth(t);

      if (t === 1) this.flight = undefined;
      else running = true;
    }

    if (this.spin.x || this.spin.y) {
      const decay = Math.exp(-elapsed / glide);
      // The exact integral of the decay, so the distance does not depend on the frame rate.
      this.turn(this.spin.x * glide * (1 - decay), this.spin.y * glide * (1 - decay));
      this.spin = { x: this.spin.x * decay, y: this.spin.y * decay };

      if (Math.hypot(this.spin.x, this.spin.y) < 0.00004) this.spin = { x: 0, y: 0 };
      else running = true;
    }

    const { active } = this;
    const target = active ? 1 : 0;
    const ease = still ? 1 : 1 - Math.exp(-elapsed / 90);
    this.dim += (target - this.dim) * ease;

    if (Math.abs(target - this.dim) < 0.01) this.dim = target;
    else running = true;

    if (!active && !this.dim) this.lit = undefined;

    if (active) {
      const away = Math.hypot(
        active.x - this.focus.x,
        active.y - this.focus.y,
        active.z - this.focus.z,
      );

      const step = away < 0.01 ? 1 : ease;

      for (const key of ["x", "y", "z"] as const)
        this.focus[key] += (active[key] - this.focus[key]) * step;

      if (step < 1) running = true;
    }

    if (this.pulse && (still || now >= this.pulse.end || !active)) this.pulse = undefined;

    if (this.pulse) running = true;

    this.wakeStart ??= now;

    if (!still && now - this.wakeStart < wakeTime) running = true;

    return running;
  }

  private draw(now: number) {
    const { width, height, pose } = this;

    if (this.stale) this.upload();
    const gap = now - this.lastFrame;
    this.lastFrame = now;
    const running = this.advance(now, Math.min(gap, 50));
    const { scale } = this;
    const sharp = Math.min(devicePixelRatio, this.gpu ? 2 : 1);
    const near = this.lit && this.neighbours.get(this.lit.id);
    project(this.stars, { pose, width, height, scale });

    for (const n of this.stars) {
      n.state = n === this.lit ? 2 : near?.has(n.id) ? 1 : 0;
      const front = smooth(clamp((n.facing - horizon) / 0.3, 0, 1));
      n.alpha = (0.12 + 0.88 * front) * (n.state ? 1 : 1 - 0.75 * this.dim);
    }

    const progress = this.pulse ? ((now - this.pulse.start) % pulseTime) / pulseTime : -1;
    const age = reducedMotion() ? 1 : clamp((now - (this.wakeStart ?? now)) / wakeTime, 0, 1);
    this.gl.draw(this.stars, {
      pose,
      width,
      height,
      scale,
      ratio: this.pace.draft ? Math.min(sharp, 1) * 0.66 : sharp,
      coarse: this.pace.draft,
      active: this.lit,
      focus: this.focus,
      dim: this.dim,
      pulse: this.pulse ? progress * 1.5 - 0.25 : -9,
      wake: 1 - (1 - age) ** 2,
    });
    this.labels(sharp, smooth(clamp(age * 2 - 1, 0, 1)));

    if (running) this.invalidate();
  }

  private tone(n: Star) {
    return this.palette.get(n.collection ?? "") || this.colours.accent;
  }

  private labels(ratio: number, appear: number) {
    const { canvas, ctx, width, height } = this;
    const [w, h] = [Math.round(width * ratio), Math.round(height * ratio)];

    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
    }

    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
    ctx.clearRect(0, 0, width, height);
    ctx.textBaseline = "middle";

    if (width >= 560 && this.dim < 1) this.legend(appear * (1 - this.dim));

    if (this.lit && this.dim) this.captions(this.lit, this.dim);
    ctx.globalAlpha = 1;
  }

  /** Collection names in a column on each side, tied to the page of theirs nearest that edge. */
  private legend(opacity: number) {
    const { width, height } = this;
    const onScreen = (n: Star) => n.sx > 0 && n.sx < width && n.sy > 0 && n.sy < height;
    const middle = width / 2;

    const columns: Record<"left" | "right", { anchor: Star; text: string }[]> = {
      left: [],
      right: [],
    };

    for (const group of this.groups) {
      const front = group.filter((n) => n.facing > 0.05 && onScreen(n));

      if (!front.length) continue;
      const centre = front.reduce((sum, n) => sum + n.sx, 0) / front.length;
      const side = centre < middle ? "left" : "right";

      const anchor = front.reduce((best, n) => ((side === "left") === n.sx < best.sx ? n : best));

      columns[side].push({
        anchor,
        text: this.names.get(anchor.collection) ?? anchor.title,
      });
    }

    this.ctx.font = `500 12px ${this.colours.font}`;

    for (const [side, column] of [
      ["left", columns.left],
      ["right", columns.right],
    ] as const) {
      const top = side === "left" ? controls.top : 12;
      const bottom = height - (side === "left" ? controls.hint : controls.zoom) - labelHeight;
      const gap = labelHeight + 8;

      const rows = column
        .slice(0, Math.max(0, Math.floor((bottom - top) / gap) + 1))
        .toSorted((a, b) => a.anchor.sy - b.anchor.sy)
        .map((label) => ({ ...label, y: label.anchor.sy - labelHeight / 2 }));

      // Push overlapping rows down, then back up from the bottom edge.
      let edge = top;

      for (const row of rows) {
        row.y = Math.max(edge, row.y);
        edge = row.y + gap;
      }

      edge = bottom;

      for (const row of rows.toReversed()) {
        row.y = Math.min(edge, row.y);
        edge = row.y - gap;
      }

      for (const { anchor, text, y } of rows) {
        const label = this.clip(text, Math.min(150, width * 0.2));
        const x = side === "left" ? 12 : width - label.width - 12;
        const from = side === "left" ? x + label.width : x;
        this.leader(anchor, from, y + labelHeight / 2, opacity * 0.55);
        this.pill(label, x, y, { opacity, colour: this.tone(anchor) });
      }
    }
  }

  /** The active page's title, then as many of its neighbours' as fit without touching. */
  private captions(active: Star, opacity: number) {
    const { ctx, width, height, colours } = this;
    const near = this.neighbours.get(active.id);
    const count = near ? [...near].filter((id) => this.visible.has(id)).length : 0;

    const taken: Box[] = [
      { x: 0, y: 0, width: 116, height: controls.top - 8 },
      { x: width - 62, y: height - controls.zoom, width: 62, height: controls.zoom },
      { x: 0, y: height - controls.hint, width: width < 560 ? 0 : 280, height: controls.hint },
    ];

    const place = (n: Star, label: { text: string; width: number }, force: boolean) => {
      const x = clamp(n.sx - label.width / 2, 6, width - label.width - 6);
      const below = { x, y: n.sy + n.size + 9, width: label.width, height: labelHeight };
      const above = { ...below, y: n.sy - n.size - 9 - labelHeight };

      const free = [below, above].find(
        (box) =>
          box.y >= 4 &&
          box.y + labelHeight <= height - 4 &&
          !taken.some((other) => overlaps(box, other)),
      );

      const box = free ?? (force ? below : undefined);

      if (box) taken.push(box);

      return box;
    };

    ctx.font = `600 13px ${colours.font}`;
    const suffix = `  ·  ${count} ${count === 1 ? "link" : "links"}`;
    const title = this.clip(active.title, Math.min(width - 32, 340), suffix);
    const own = active.sx > 0 && active.sx < width && place(active, title, true);

    if (own) this.pill(title, own.x, own.y, { opacity, colour: colours.ink, solid: true });
    ctx.font = `500 12px ${colours.font}`;

    // Front to back, so the closest neighbours get the space.
    for (const n of this.stars.toReversed()) {
      if (n.state !== 1 || n.facing < 0 || n.sx < 0 || n.sx > width) continue;
      const label = this.clip(n.title, 170);
      const box = place(n, label, false);

      if (box) this.pill(label, box.x, box.y, { opacity, colour: this.tone(n) });
    }
  }

  private clip(text: string, max: number, suffix = "") {
    const { ctx } = this;
    let short = text;

    while (short.length > 1 && ctx.measureText(short + suffix).width > max)
      short = `${short.slice(0, -2).trimEnd()}…`;

    return { text: short + suffix, width: ctx.measureText(short + suffix).width + 18 };
  }

  private leader(n: Star, x: number, y: number, opacity: number) {
    const { ctx } = this;
    const bend = x + Math.sign(n.sx - x) * 16;
    ctx.globalAlpha = opacity;
    ctx.strokeStyle = this.tone(n);
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(bend, y);
    ctx.lineTo(n.sx, n.sy);
    ctx.stroke();
  }

  private pill(
    label: { text: string; width: number },
    x: number,
    y: number,
    look: { opacity: number; colour: string; solid?: boolean },
  ) {
    const { ctx } = this;
    ctx.globalAlpha = look.opacity * (look.solid ? 0.96 : 0.72);
    ctx.fillStyle = this.colours.ground;
    ctx.beginPath();
    ctx.roundRect(x, y, label.width, labelHeight, 8);
    ctx.fill();
    ctx.globalAlpha = look.opacity;
    ctx.fillStyle = look.colour;
    ctx.fillText(label.text, x + 9, y + labelHeight / 2 + 0.5);
  }
}
