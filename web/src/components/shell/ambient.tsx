import { useEffect, useRef } from "react";

import { useTheme } from "../../lib/cockpit.tsx";

/** A drifting starfield with faint constellation lines between near neighbours: the "neurons". */
function Starfield({ still }: { still: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const element = canvas.current;
    const context = element?.getContext("2d");

    if (!element || !context) return undefined;
    let width = 0;
    let height = 0;
    let frame = 0;
    const ratio = Math.min(window.devicePixelRatio || 1, 2);

    const accent = () =>
      getComputedStyle(document.documentElement).getPropertyValue("--accent-color").trim() ||
      "#7c9cff";

    interface Star {
      x: number;
      y: number;
      z: number;
      vx: number;
      vy: number;
      phase: number;
    }

    let stars: Star[] = [];

    const resize = () => {
      width = element.clientWidth;
      height = element.clientHeight;
      element.width = width * ratio;
      element.height = height * ratio;
      context.setTransform(ratio, 0, 0, ratio, 0, 0);
      const count = Math.round(Math.min(220, (width * height) / 9000));

      stars = Array.from({ length: count }, () => ({
        x: Math.random() * width,
        y: Math.random() * height,
        z: Math.random() * 0.9 + 0.1,
        vx: (Math.random() - 0.5) * 0.06,
        vy: (Math.random() - 0.5) * 0.06,
        phase: Math.random() * Math.PI * 2,
      }));
    };

    const draw = (time: number) => {
      context.clearRect(0, 0, width, height);
      const color = accent();

      for (const star of stars) {
        if (!still) {
          star.x = (star.x + star.vx * star.z + width) % width;
          star.y = (star.y + star.vy * star.z + height) % height;
        }
      }

      context.lineWidth = 0.6;

      for (let i = 0; i < stars.length; i += 1) {
        const a = stars[i];

        if (!a || a.z < 0.55) continue;

        for (let j = i + 1; j < stars.length; j += 1) {
          const b = stars[j];

          if (!b || b.z < 0.55) continue;
          const distance = Math.hypot(a.x - b.x, a.y - b.y);

          if (distance < 110) {
            context.globalAlpha = (1 - distance / 110) * 0.22;
            context.strokeStyle = color;
            context.beginPath();
            context.moveTo(a.x, a.y);
            context.lineTo(b.x, b.y);
            context.stroke();
          }
        }
      }

      for (const star of stars) {
        const twinkle = still ? 1 : 0.65 + Math.sin(time / 900 + star.phase) * 0.35;
        context.globalAlpha = star.z * twinkle * 0.9;
        context.fillStyle = star.z > 0.8 ? color : "#ffffff";
        context.beginPath();
        context.arc(star.x, star.y, star.z * 1.3, 0, Math.PI * 2);
        context.fill();
      }

      context.globalAlpha = 1;

      if (!still) frame = requestAnimationFrame(draw);
    };

    resize();
    frame = requestAnimationFrame(draw);

    const observer = new ResizeObserver(() => {
      resize();

      if (still) draw(0);
    });

    observer.observe(element);

    const visibility = () => {
      cancelAnimationFrame(frame);

      if (!document.hidden) frame = requestAnimationFrame(draw);
    };

    document.addEventListener("visibilitychange", visibility);

    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      document.removeEventListener("visibilitychange", visibility);
    };
  }, [still]);

  return <canvas ref={canvas} className="ambient-canvas" aria-hidden="true" />;
}

/** The fixed light behind every page, chosen by `background:` in `.brain/theme.md`. */
export function Ambient() {
  const { theme } = useTheme();

  const reduced =
    theme.motion === "none" || window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;

  return (
    <div className="ambient" aria-hidden="true" data-testid="ambient">
      {theme.background !== "plain" && (
        <div className="ambient-layer">
          {(theme.background === "aurora" || theme.background === "nebula") && (
            <>
              <div className="ambient-blob" data-blob="1" />
              <div className="ambient-blob" data-blob="2" />
              <div className="ambient-blob" data-blob="3" />
            </>
          )}
          {theme.background === "nebula" && <div className="ambient-nebula" />}
          {theme.background === "grid" && (
            <>
              <div className="ambient-horizon" />
              <div className="ambient-grid" />
            </>
          )}
          {theme.background === "mesh" && <div className="ambient-mesh" />}
          {(theme.background === "stars" || theme.background === "nebula") && (
            <Starfield still={reduced} />
          )}
          {theme.background === "stars" && <div className="ambient-blob" data-blob="1" />}
        </div>
      )}
      <div className="ambient-vignette" />
      {theme.grain && <div className="ambient-grain" />}
    </div>
  );
}
