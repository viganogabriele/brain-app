/** Time constant, in milliseconds, of a fling's decay. */
export const glide = 220;

export interface Gesture {
  /** Radians, following the finger. */
  rotate: (x: number, y: number) => void;
  /** Radians per millisecond, left to glide to a stop. */
  fling: (x: number, y: number) => void;
  /** The pointer took hold: whatever is moving stops under it. */
  grab: () => void;
  zoom: (factor: number) => void;
  hover: (event?: PointerEvent) => void;
  click: (event: PointerEvent) => void;
  reset: () => void;
}

const radians = 0.008;

/** An arrow key press glides about 11 degrees. */
const key = 0.2 / glide;

export function orbit(canvas: HTMLCanvasElement, g: Gesture, signal: AbortSignal) {
  const points = new Map<number, PointerEvent>();
  let start: PointerEvent | undefined;
  let velocity = { x: 0, y: 0 };

  const span = () => {
    const [a, b] = points.values();

    return a && b ? Math.max(1, Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY)) : 1;
  };

  canvas.addEventListener(
    "pointerdown",
    (e) => {
      if (e.button !== 0) return;
      canvas.setPointerCapture(e.pointerId);
      points.set(e.pointerId, e);
      start = points.size === 1 ? e : undefined;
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
      const before = span();
      points.set(e.pointerId, e);

      if (points.size > 1) g.zoom(span() / before);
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
  canvas.addEventListener("pointerleave", () => g.hover(), { signal });
  canvas.addEventListener(
    "wheel",
    (e) => {
      e.preventDefault();
      g.zoom(Math.exp(-Math.sign(e.deltaY) * Math.min(0.3, Math.abs(e.deltaY) * 0.002)));
    },
    { signal, passive: false },
  );
  canvas.addEventListener(
    "keydown",
    (e) => {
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
