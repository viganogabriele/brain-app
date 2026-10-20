import { cleanup, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";

import { CollectionBoard } from "../../src/components/collection/collection-board.tsx";
import { collection, items, mount } from "./fixtures.tsx";

afterEach(cleanup);

it("keeps enum order and includes outside and empty columns with counts", async () => {
  mount(<CollectionBoard collection={collection} items={items} field="phase" today="2026-10-20" />);
  const columns = await screen.findAllByRole("region");
  expect(columns.map((column) => column.getAttribute("aria-label"))).toEqual([
    "Second",
    "First",
    "Other",
    "(empty)",
  ]);

  for (const column of columns) {
    expect(within(column).getByRole("heading").textContent).toContain("1");
    expect(within(column).getAllByRole("article")).toHaveLength(1);
    expect(within(column).getByRole("link").getAttribute("draggable")).toBeNull();
  }
});
