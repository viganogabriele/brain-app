export interface Gesture {
  rotate: (x: number, y: number) => void;
  zoom: (factor: number) => void;
  hover: (event?: PointerEvent) => void;
  click: (event: PointerEvent) => void;
  reset: () => void;
}

export function orbit(canvas: HTMLCanvasElement, g: Gesture, signal: AbortSignal) {
  const points = new Map<number, PointerEvent>();
  let start: PointerEvent | undefined;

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
      g.hover();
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
      else g.rotate((e.clientX - prev.clientX) * 0.008, (e.clientY - prev.clientY) * 0.008);
    },
    { signal },
  );
  canvas.addEventListener(
    "pointerup",
    (e) => {
      if (points.delete(e.pointerId) && start) g.click(e);
      start = undefined;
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
          g.rotate(-0.16, 0);
          break;
        case "ArrowRight":
          g.rotate(0.16, 0);
          break;
        case "ArrowUp":
          g.rotate(0, -0.16);
          break;
        case "ArrowDown":
          g.rotate(0, 0.16);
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
