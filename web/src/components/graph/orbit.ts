import { holdSpace } from "./hold-space.ts";

/** Time constant, in milliseconds, of a fling's decay. */
export const glide = 220;

export interface Gesture {
  /** Radians, following the finger. */
  rotate: (x: number, y: number) => void;
  /** Radians per millisecond, left to glide to a stop. */
  fling: (x: number, y: number) => void;
  /** The pointer took hold: whatever is moving stops under it. */
  grab: () => void;
  /** Pixels the view is dragged by, without turning it. */
  pan: (x: number, y: number) => void;
  /** `at` is the point of the canvas to keep still; without it the middle stays. */
  zoom: (factor: number, at?: { x: number; y: number }) => void;
  hover: (event?: PointerEvent) => void;
  click: (event: PointerEvent) => void;
  reset: () => void;
}

const radians = 0.008;

/** An arrow key press glides about 11 degrees. */
const key = 0.2 / glide;

/** Pixels one Shift and arrow key press moves the view. */
const step = 48;

const arrows = new Map([
  ["ArrowLeft", { x: -1, y: 0 }],
  ["ArrowRight", { x: 1, y: 0 }],
  ["ArrowUp", { x: 0, y: -1 }],
  ["ArrowDown", { x: 0, y: 1 }],
]);

export function orbit(canvas: HTMLCanvasElement, g: Gesture, signal: AbortSignal) {
  const points = new Map<number, PointerEvent>();
  let start: PointerEvent | undefined;
  let velocity = { x: 0, y: 0 };
  let panning = false;
  const space = holdSpace(canvas, signal);

  const onCanvas = (x: number, y: number) => {
    const box = canvas.getBoundingClientRect();

    return { x: x - box.left, y: y - box.top };
  };

  /** Distance and midpoint of the two fingers. */
  const pinch = () => {
    const [a, b] = points.values();

    return a && b
      ? {
          span: Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)),
          x: (a.clientX + b.clientX) / 2,
          y: (a.clientY + b.clientY) / 2,
        }
      : { span: 1, x: 0, y: 0 };
  };

  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button > 2) return;

      // The middle button would start the browser's autoscroll.
      if (e.button === 1) e.preventDefault();

      canvas.setPointerCapture(e.pointerId);
      points.set(e.pointerId, e);
      panning = e.button !== 0 || e.shiftKey || space();
      start = points.size === 1 && !panning ? e : undefined;
      velocity = { x: 0, y: 0 };
      g.hover();
      g.grab();
    },
    { signal },
  );
  canvas.addEventListener(
    "pointermove",
    (e) => {
      const prev = points.get(e.pointerId);

      if (!prev) {
        if (!points.size) g.hover(e);

        return;
      }

      if (start && Math.hypot(e.clientX - start.clientX, e.clientY - start.clientY) < 5) return;
      start = undefined;

      // Space can also join a drag under way; the drag then keeps moving the view until it ends.
      if (space() && !panning) {
        panning = true;
        velocity = { x: 0, y: 0 };
      }

      const before = pinch();
      points.set(e.pointerId, e);

      if (points.size > 1) {
        const after = pinch();
        g.zoom(after.span / before.span, onCanvas(before.x, before.y));
        g.pan(after.x - before.x, after.y - before.y);
      } else if (panning) g.pan(e.clientX - prev.clientX, e.clientY - prev.clientY);
      else {
        const x = (e.clientX - prev.clientX) * radians;
        const y = (e.clientY - prev.clientY) * radians;
        const elapsed = Math.max(1, e.timeStamp - prev.timeStamp);
        velocity = {
          x: velocity.x * 0.6 + (x / elapsed) * 0.4,
          y: velocity.y * 0.6 + (y / elapsed) * 0.4,
        };
        g.rotate(x, y);
      }
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      const last = points.get(e.pointerId);

      if (!points.delete(e.pointerId)) return;

      if (start) g.click(e);
      // A pause before letting go means "leave it here".
      else if (last && (velocity.x || velocity.y) && e.timeStamp - last.timeStamp < 60)
        g.fling(velocity.x, velocity.y);
      start = undefined;
      velocity = { x: 0, y: 0 };
    },
    { signal },
  );
  canvas.addEventListener(
    "lostpointercapture",
    (e) => {
      if (points.delete(e.pointerId)) start = undefined;
    },
    { signal },
  );
  canvas.addEventListener("contextmenu", (e) => e.preventDefault(), { signal });
  canvas.addEventListener("pointerleave", () => g.hover(), { signal });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      const factor = Math.exp(-Math.sign(e.deltaY) * Math.min(0.3, Math.abs(e.deltaY) * 0.002));
      g.zoom(factor, onCanvas(e.clientX, e.clientY));
    },
    { signal, passive: false },
  );
  canvas.addEventListener(
    "keydown",
    (e) => {
      const arrow = arrows.get(e.key);

      if (arrow && e.shiftKey) {
        g.pan(arrow.x * step, arrow.y * step);
        e.preventDefault();

        return;
      }

      switch (e.key) {
        case "ArrowLeft":
          g.fling(-key, 0);
          break;
        case "ArrowRight":
          g.fling(key, 0);
          break;
        case "ArrowUp":
          g.fling(0, -key);
          break;
        case "ArrowDown":
          g.fling(0, key);
          break;
        case "+":
        case "=":
          g.zoom(1.2);
          break;
        case "-":
          g.zoom(1 / 1.2);
          break;
        case "Home":
          g.reset();
          break;
        default:
          return;
      }

      e.preventDefault();
    },
    { signal },
  );
}
