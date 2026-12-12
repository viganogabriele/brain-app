import { useEffect } from "react";

/** The desktop shell (sidebar, chat pane): the same query as the `desk:` variant in index.css. */
export const DESKTOP_SHELL = "(min-width: 768px) and (min-height: 512px)";

/** True when the phone shell (dock, full-screen chat) is in use. */
export function isPhoneShell(): boolean {
  return !(window.matchMedia?.(DESKTOP_SHELL).matches ?? true);
}

/** Height of what covers the bottom of the layout viewport (the on-screen keyboard), in CSS pixels. */
export function keyboardInset(
  innerHeight: number,
  visual: { height: number; offsetTop: number } | null,
): number {
  if (!visual) return 0;

  return Math.max(0, Math.round(innerHeight - visual.height - visual.offsetTop));
}

/**
 * Keeps `--keyboard-inset` on `<html>` equal to the on-screen keyboard's height, so bottom sheets and the
 * phone composer sit above it instead of under it (iOS does not resize the layout viewport).
 */
export function useKeyboardInset(root: HTMLElement = document.documentElement) {
  useEffect(() => {
    const visual = window.visualViewport;

    const update = () =>
      root.style.setProperty("--keyboard-inset", `${keyboardInset(window.innerHeight, visual)}px`);

    update();
    visual?.addEventListener("resize", update);
    visual?.addEventListener("scroll", update);

    return () => {
      visual?.removeEventListener("resize", update);
      visual?.removeEventListener("scroll", update);
    };
  }, [root]);
}
