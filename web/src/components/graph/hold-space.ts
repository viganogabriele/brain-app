function isField(target: EventTarget | null) {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || target.matches("input, textarea, select"))
  );
}

/**
 * Tells whether Space is held for `view`: pressed with the pointer over it, so it needs no focus,
 * until released. A button clicked earlier keeps the focus but not Space; one reached with Tab does,
 * until the pointer moves over the view again. Meanwhile the page does not scroll and the view carries `data-space`.
 */
export function holdSpace(view: HTMLElement, signal: AbortSignal) {
  let over = false;
  let held = false;

  const hold = (next: boolean) => {
    held = next;
    view.toggleAttribute("data-space", next);
  };

  view.addEventListener("pointerenter", () => (over = true), { signal });
  view.addEventListener("pointermove", () => (over = true), { signal });
  view.addEventListener("pointerleave", () => (over = false), { signal });
  window.addEventListener(
    "keydown",
    (e) => {
      if (e.key === "Tab") over = false;

      if (e.code !== "Space") return;

      if (!held) {
        if (!over || e.repeat || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;

        if (isField(e.target)) return;
        hold(true);
      }

      // Repeats too: each one would scroll the page.
      e.preventDefault();
    },
    { signal },
  );
  window.addEventListener(
    "keyup",
    (e) => {
      if (e.code !== "Space" || !held) return;
      e.preventDefault();
      hold(false);
    },
    { signal },
  );
  // The release never arrives when the window loses focus.
  window.addEventListener("blur", () => hold(false), { signal });

  return () => held;
}
