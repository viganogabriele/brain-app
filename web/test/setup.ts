import { configure } from "@testing-library/react";

configure({ asyncUtilTimeout: 3000 });

if (globalThis.window) window.scrollTo = () => {};

// Radix components use pointer capture and scrolling in real browsers. jsdom has no implementations.
if (globalThis.HTMLElement)
  Object.defineProperties(HTMLElement.prototype, {
    hasPointerCapture: { configurable: true, writable: true, value: () => false },
    setPointerCapture: { configurable: true, writable: true, value: () => {} },
    releasePointerCapture: { configurable: true, writable: true, value: () => {} },
    scrollIntoView: { configurable: true, writable: true, value: () => {} },
  });

if (globalThis.window && !globalThis.ResizeObserver)
  globalThis.ResizeObserver = class {
    observe() {}
    unobserve() {}
    disconnect() {}
  };
