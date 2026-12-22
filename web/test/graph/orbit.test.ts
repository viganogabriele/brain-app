import { expect, it, onTestFinished, vi } from "vite-plus/test";

import { orbit } from "../../src/components/graph/orbit.ts";

const space = (type: string, target: EventTarget = document.body) => {
  const event = new KeyboardEvent(type, { code: "Space", bubbles: true, cancelable: true });
  target.dispatchEvent(event);

  return event.defaultPrevented;
};

function setup() {
  const canvas = document.createElement("canvas");
  canvas.setPointerCapture = () => undefined;
  const abort = new AbortController();
  onTestFinished(() => abort.abort());

  const calls = {
    rotate: vi.fn(),
    fling: vi.fn(),
    grab: vi.fn(),
    zoom: vi.fn(),
    pan: vi.fn(),
    hover: vi.fn(),
    click: vi.fn(),
    reset: vi.fn(),
  };

  orbit(canvas, calls, abort.signal);

  const send = (type: string, id: number, x: number, y: number, time: number, button = 0) => {
    const event = new MouseEvent(type, { clientX: x, clientY: y, button, cancelable: true });
    Object.defineProperties(event, { pointerId: { value: id }, timeStamp: { value: time } });
    canvas.dispatchEvent(event);
  };

  return { canvas, abort, calls, send };
}

it("treats a still press as a click and a drag as a rotation that glides on release", () => {
  const { calls, send } = setup();
  send("pointerdown", 1, 10, 10, 0);
  send("pointermove", 1, 12, 11, 8);
  send("pointerup", 1, 12, 11, 16);
  expect(calls.click).toHaveBeenCalledOnce();
  expect(calls.rotate).not.toHaveBeenCalled();

  send("pointerdown", 1, 10, 10, 100);
  send("pointermove", 1, 40, 10, 116);
  send("pointermove", 1, 70, 10, 132);
  send("pointerup", 1, 70, 10, 140);
  expect(calls.click).toHaveBeenCalledOnce();
  expect(calls.rotate).toHaveBeenCalledTimes(2);
  expect(calls.fling).toHaveBeenCalledOnce();
  expect(calls.fling.mock.calls[0]?.[0]).toBeGreaterThan(0);
});

it("stays put after a pause before release and never flings out of a pinch", () => {
  const { calls, send } = setup();
  send("pointerdown", 1, 10, 10, 0);
  send("pointermove", 1, 60, 10, 16);
  send("pointerup", 1, 60, 10, 400);
  expect(calls.fling).not.toHaveBeenCalled();

  send("pointerdown", 1, 0, 0, 500);
  send("pointerdown", 2, 100, 0, 510);
  send("pointermove", 2, 200, 0, 520);
  expect(calls.zoom).toHaveBeenLastCalledWith(2, { x: 50, y: 0 });
  expect(calls.pan).toHaveBeenLastCalledWith(50, 0);
  send("pointerup", 2, 200, 0, 525);
  send("pointerup", 1, 0, 0, 530);
  expect(calls.fling).not.toHaveBeenCalled();
  expect(calls.click).not.toHaveBeenCalled();
});

it("moves the view with the secondary button or Shift and the arrows, never turning it", () => {
  const { canvas, calls, send } = setup();
  send("pointerdown", 1, 10, 10, 0, 2);
  send("pointermove", 1, 13, 14, 16, 2);
  send("pointerup", 1, 13, 14, 20, 2);
  canvas.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowLeft", shiftKey: true }));
  expect(calls.pan.mock.calls).toEqual([
    [3, 4],
    [-48, 0],
  ]);
  expect(calls.rotate).not.toHaveBeenCalled();
  expect(calls.fling).not.toHaveBeenCalled();
  expect(calls.click).not.toHaveBeenCalled();
});

it("answers the keyboard and stops listening once aborted", () => {
  const { canvas, abort, calls } = setup();
  const press = (key: string) => canvas.dispatchEvent(new KeyboardEvent("keydown", { key }));
  press("ArrowRight");
  press("+");
  press("Home");
  expect(calls.fling).toHaveBeenCalledOnce();
  expect(calls.zoom).toHaveBeenCalledWith(1.2);
  expect(calls.reset).toHaveBeenCalledOnce();
  abort.abort();
  press("Home");
  expect(calls.reset).toHaveBeenCalledOnce();
});

it("moves the view while Space is held over it, and leaves Space alone elsewhere", () => {
  const { canvas, abort, calls, send } = setup();

  const field = document.createElement("input");
  document.body.append(field);

  expect(space("keydown")).toBe(false);
  send("pointerenter", 1, 10, 10, 0);
  expect(space("keydown", field)).toBe(false);
  window.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab" }));
  expect(space("keydown")).toBe(false);
  send("pointermove", 1, 10, 10, 0);
  expect(space("keydown")).toBe(true);

  // A press that does not move is no click, and the drag outlives the key.
  send("pointerdown", 1, 10, 10, 0);
  send("pointermove", 1, 13, 14, 16);
  space("keyup");
  send("pointermove", 1, 15, 14, 32);
  send("pointerup", 1, 15, 14, 40);
  expect(calls.pan.mock.calls).toEqual([
    [3, 4],
    [2, 0],
  ]);
  expect(calls.rotate).not.toHaveBeenCalled();
  expect(calls.fling).not.toHaveBeenCalled();
  expect(calls.click).not.toHaveBeenCalled();

  // Released: a drag turns the view again.
  send("pointerdown", 1, 10, 10, 100);
  send("pointermove", 1, 40, 10, 116);
  expect(calls.rotate).toHaveBeenCalledOnce();

  // Pressed halfway through a drag, it takes over.
  space("keydown");
  send("pointermove", 1, 50, 10, 132);
  expect(calls.pan).toHaveBeenLastCalledWith(10, 0);
  send("pointerup", 1, 50, 10, 140);
  expect(calls.fling).not.toHaveBeenCalled();

  window.dispatchEvent(new Event("blur"));
  expect(canvas.hasAttribute("data-space")).toBe(false);
  field.remove();
  abort.abort();
  expect(space("keydown")).toBe(false);
});
