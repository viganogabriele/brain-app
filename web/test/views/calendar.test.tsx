import { cleanup, fireEvent, screen, within } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";

import { CollectionCalendar } from "../../src/components/collection/calendar.tsx";
import { collection, items, mount } from "./fixtures.tsx";

afterEach(cleanup);

it("places full dates on their day, excludes partial dates and navigates months", async () => {
  const { container } = mount(
    <CollectionCalendar collection={collection} items={items} field="when" today="2026-10-20" />,
  );

  await screen.findByRole("heading", { name: "October 2026" });
  const day = container.querySelector<HTMLElement>('[data-day="2026-10-19"]');
  expect(day).not.toBeNull();

  if (!day) throw new Error("Missing calendar day");
  expect(within(day).getByRole("link", { name: "Alpha" }).getAttribute("href")).toBe(
    "/items/shelves/alpha.md",
  );
  expect(screen.queryByRole("link", { name: "Delta" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  expect(screen.getByRole("heading", { name: "November 2026" })).toBeTruthy();
  expect(screen.queryByRole("link", { name: "Alpha" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Previous month" }));
  expect(screen.getByRole("heading", { name: "October 2026" })).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Next month" }));
  fireEvent.click(screen.getByRole("button", { name: "Today" }));
  expect(screen.getByRole("heading", { name: "October 2026" })).toBeTruthy();
});
