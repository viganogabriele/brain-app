import {
  createMemoryHistory,
  createRootRoute,
  createRouter,
  RouterProvider,
} from "@tanstack/react-router";
import { cleanup, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vite-plus/test";

import { Markdown } from "../../src/components/markdown/markdown.tsx";

afterEach(cleanup);

function setup(text: string) {
  const root = createRootRoute({
    component: () => (
      <Markdown
        text={text}
        resolve={(target) =>
          target === "missing"
            ? null
            : { path: "reading/books/the-quiet-garden.md", title: "The Quiet Garden" }
        }
      />
    ),
  });

  const router = createRouter({
    routeTree: root,
    history: createMemoryHistory({ initialEntries: ["/"] }),
  });

  return render(<RouterProvider router={router} />);
}

describe("wikilink markdown", () => {
  it("renders all four forms with the resolved title or alias", async () => {
    setup(
      "[[the-quiet-garden]] [[the-quiet-garden|Garden alias]] [[the-quiet-garden#Chapter]] [[reading/books/the-quiet-garden]]",
    );
    const links = await screen.findAllByRole("link");
    expect(links.map((link) => link.textContent)).toEqual([
      "The Quiet Garden",
      "Garden alias",
      "The Quiet Garden",
      "The Quiet Garden",
    ]);
    expect(links.map((link) => link.getAttribute("href"))).toEqual(
      Array.from({ length: 4 }, () => "/items/reading/books/the-quiet-garden.md"),
    );
  });

  it("marks unresolved links with a red dotted underline and accessible explanation", async () => {
    setup("[[missing]] [[missing|Lost]]");
    const unresolved = await screen.findAllByLabelText("Unresolved link");
    expect(unresolved.map((node) => node.textContent)).toEqual(["missing", "Lost"]);
    expect(
      unresolved.every(
        (node) =>
          node.classList.contains("text-destructive") &&
          node.classList.contains("decoration-dotted"),
      ),
    ).toBe(true);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("shows a wikilink address that cannot be decoded as an unresolved link", async () => {
    setup("Before [x](#wikilink:%FF) after.");
    expect((await screen.findByLabelText("Unresolved link")).textContent).toBe("%FF");
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("leaves inline and fenced code untouched", async () => {
    const { container } = setup("`[[the-quiet-garden]]`\n\n```md\n[[the-quiet-garden]]\n```");
    await screen.findAllByText("[[the-quiet-garden]]");
    expect(container.querySelectorAll("code")).toHaveLength(2);
    expect(screen.queryByRole("link")).toBeNull();
  });

  it("renders GFM tables and drops raw HTML", async () => {
    const { container } = setup(
      '| Book | Score |\n| --- | --- |\n| [[the-quiet-garden]] | 4 |\n\n<script>alert("bad")</script>\n\n<div data-unsafe="yes">Raw</div>',
    );

    expect(await screen.findByRole("table")).toBeTruthy();
    expect(screen.getByRole("cell", { name: "4" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "The Quiet Garden" })).toBeTruthy();
    expect(container.querySelector("script, [data-unsafe]")).toBeNull();
  });
});

it("keeps prose wikilinks inline with hover and keyboard focus styles", async () => {
  setup("Before [[the-quiet-garden]] after.");
  const link = await screen.findByRole("link", { name: "The Quiet Garden" });
  expect(link.parentElement?.tagName).toBe("P");
  expect(link.parentElement?.textContent).toBe("Before The Quiet Garden after.");
  expect(link.classList.contains("text-primary")).toBe(true);
  expect(link.classList.contains("underline")).toBe(true);
  expect(link.classList.contains("focus-visible:ring-2")).toBe(true);

  for (const token of ["min-h-11", "inline-flex", "bg-muted", "px-2"]) {
    expect(link.classList.contains(token)).toBe(false);
  }
});

it("blocks external images, protocol-relative URLs and malformed URLs while allowing same-origin images", async () => {
  setup(
    "![external](https://evil.example/leak?secret=value) ![protocol](//evil.example/leak) ![bad](http://[) ![local](/assets/local.png)",
  );
  await screen.findByText("external");
  const images = screen.getAllByRole("img");
  expect(images).toHaveLength(1);
  expect(images[0]?.getAttribute("src")).toBe("/assets/local.png");
});
