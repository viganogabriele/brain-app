import { useEffect, useRef } from "react";

const DELAY_MS = 350;
const GAP = 8;
const EDGE = 8;

/** Whether the element already shows its whole tip: a tip that only repeats readable text is noise. */
function repeats(target: HTMLElement, text: string): boolean {
  if (target.textContent.trim() !== text.trim()) return false;

  return ![target, ...target.querySelectorAll("*")].some(
    (element) =>
      element.scrollWidth > element.clientWidth + 1 ||
      element.scrollHeight > element.clientHeight + 1,
  );
}

/**
 * The one tooltip of the app, for every element with a `data-tip`. A single bubble that follows the hovered
 * or focused element costs nothing per row, which a tooltip component around each control would.
 */
export function AppTip() {
  const bubble = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const element = bubble.current;

    if (!element) return undefined;

    let timer = 0;
    let current: HTMLElement | null = null;

    const hide = () => {
      window.clearTimeout(timer);
      current = null;
      delete element.dataset.open;
    };

    const show = (target: HTMLElement) => {
      const text = target.dataset.tip;

      if (!text || !target.isConnected || repeats(target, text)) return;
      element.textContent = text;
      const anchor = target.getBoundingClientRect();
      const { width, height } = element.getBoundingClientRect();
      const above = anchor.top - height - GAP;
      const centre = anchor.left + anchor.width / 2 - width / 2;
      const left = Math.max(EDGE, Math.min(centre, window.innerWidth - width - EDGE));
      const top = above >= EDGE ? above : anchor.bottom + GAP;

      element.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
      element.dataset.open = "";
    };

    const aim = (event: Event, delay: number) => {
      const target =
        event.target instanceof Element ? event.target.closest<HTMLElement>("[data-tip]") : null;

      if (target === current) return;
      hide();

      if (!target) return;
      current = target;
      timer = window.setTimeout(() => show(target), delay);
    };

    const over = (event: PointerEvent) => {
      if (event.pointerType === "mouse") aim(event, DELAY_MS);
    };

    const focus = (event: FocusEvent) => {
      if (event.target instanceof Element && event.target.matches(":focus-visible")) aim(event, 0);
    };

    const key = (event: KeyboardEvent) => {
      if (event.key === "Escape") hide();
    };

    document.addEventListener("pointerover", over, { passive: true });
    document.addEventListener("focusin", focus);
    document.addEventListener("focusout", hide);
    document.addEventListener("pointerdown", hide, { passive: true });
    document.addEventListener("keydown", key);
    document.addEventListener("scroll", hide, { passive: true, capture: true });

    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("pointerover", over);
      document.removeEventListener("focusin", focus);
      document.removeEventListener("focusout", hide);
      document.removeEventListener("pointerdown", hide);
      document.removeEventListener("keydown", key);
      document.removeEventListener("scroll", hide, { capture: true });
    };
  }, []);

  return <div ref={bubble} data-app-tip aria-hidden="true" />;
}
