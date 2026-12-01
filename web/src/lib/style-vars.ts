/** CSS custom properties a component sets from runtime values (an index, a ratio, a colour). */
export type StyleVars = Record<`--${string}`, string | number>;

/**
 * A ref callback that writes CSS custom properties onto an element, for values only known at runtime.
 * Stylesheets read them (`width: calc(100% * var(--ratio))`), so markup never carries inline styles.
 */
export function styleVars(vars: StyleVars) {
  return (element: HTMLElement | SVGElement | null) => {
    if (!element) return;

    for (const [name, value] of Object.entries(vars))
      element.style.setProperty(name, String(value));
  };
}
