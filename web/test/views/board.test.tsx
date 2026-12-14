import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";

import { CollectionBoard } from "../../src/components/collection/collection-board.tsx";
import { collection, field, item, items, mount } from "./fixtures.tsx";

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

it("collapses a long never-met lane until expanded", async () => {
  const people = {
    ...collection,
    fields: [field("closeness", "enum", { values: ["never-met", "close"] })],
  };

  const contacts = Array.from({ length: 11 }, (_, i) =>
    item(`Contact ${i}`, { closeness: "never-met" }),
  );

  contacts.push(item("Friend", { closeness: "close" }));
  mount(
    <CollectionBoard collection={people} items={contacts} field="closeness" today="2026-12-14" />,
  );
  const lane = await screen.findByRole("region", { name: "never-met" });

  expect(within(lane).queryAllByRole("article")).toHaveLength(0);
  fireEvent.click(within(lane).getByRole("button", { name: "Expand never-met 11" }));
  expect(within(lane).getAllByRole("article")).toHaveLength(11);
});
