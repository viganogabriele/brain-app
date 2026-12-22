import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vite-plus/test";

import { LoadError, describeLoadError, layoutFor } from "../src/components/shell/page-state.tsx";
import { ApiRequestError } from "../src/lib/api.ts";
import { keyboardInset } from "../src/lib/viewport.ts";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("page states", () => {
  it("tells offline, unreachable, server errors and not found apart", () => {
    expect(describeLoadError(new TypeError("Failed to fetch"), false).kind).toBe("offline");
    expect(describeLoadError(new TypeError("Failed to fetch"), true).kind).toBe("unreachable");
    expect(
      describeLoadError(new ApiRequestError(502, "http_error", "Bad Gateway"), true).kind,
    ).toBe("unreachable");
    const server = describeLoadError(new ApiRequestError(500, "internal", "Boom"), true);
    expect(server.kind).toBe("server");
    expect(server.description).toContain("HTTP 500");
    expect(describeLoadError(new ApiRequestError(404, "not-found", "Gone"), true).kind).toBe(
      "not-found",
    );
  });

  it("retries by itself while the server is unreachable", () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    render(<LoadError error={new TypeError("Failed to fetch")} retry={retry} />);
    expect(screen.getByText("The server is not answering")).toBeTruthy();
    vi.advanceTimersByTime(8000);
    expect(retry).toHaveBeenCalledTimes(1);
    fireEvent.click(screen.getByRole("button", { name: "Retry now" }));
    expect(retry).toHaveBeenCalledTimes(2);
  });

  it("does not retry a server error on its own", () => {
    vi.useFakeTimers();
    const retry = vi.fn();
    render(<LoadError error={new ApiRequestError(500, "internal", "Boom")} retry={retry} />);
    vi.advanceTimersByTime(30_000);
    expect(retry).not.toHaveBeenCalled();
  });

  it("picks a skeleton with the outline of the page", () => {
    expect(layoutFor("/")).toBe("dashboard");
    expect(layoutFor("/d/work")).toBe("dashboard");
    expect(layoutFor("/items/notes/a.md")).toBe("item");
    expect(layoutFor("/c/books")).toBe("list");
    expect(layoutFor("/graph")).toBe("page");
  });

  it("measures the on-screen keyboard from the visual viewport", () => {
    expect(keyboardInset(844, null)).toBe(0);
    expect(keyboardInset(844, { height: 500, offsetTop: 0 })).toBe(344);
    expect(keyboardInset(844, { height: 844, offsetTop: 0 })).toBe(0);
  });
});
