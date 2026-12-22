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
  const monthRow = screen.getByRole("button", { name: "Next month" }).parentElement?.parentElement;

  if (!monthRow) throw new Error("Missing month controls");
  fireEvent.click(within(monthRow).getByRole("button", { name: "Today" }));
  expect(screen.getByRole("heading", { name: "October 2026" })).toBeTruthy();
});

it("shows one phone navigation row with the month in its week label and Today", async () => {
  mount(
    <CollectionCalendar collection={collection} items={items} field="when" today="2026-10-20" />,
  );
  const previous = await screen.findByRole("button", { name: "Previous week" });
  const row = previous.parentElement;

  if (!row) throw new Error("Missing week controls");
  expect(row.classList.contains("md:hidden")).toBe(true);
  expect(
    within(row)
      .getAllByRole("button")
      .map((button) => button.getAttribute("aria-label") ?? button.textContent),
  ).toEqual(["Previous week", "Next week", "Today"]);
  expect(within(row).getByText("Week of 19 Oct")).toBeTruthy();
  const monthRow = screen.getByRole("heading", { name: "October 2026" }).parentElement;
  expect(monthRow?.classList.contains("hidden")).toBe(true);
  expect(monthRow?.classList.contains("md:flex")).toBe(true);
  fireEvent.click(within(row).getByRole("button", { name: "Next week" }));
  expect(within(row).getByText("Week of 26 Oct")).toBeTruthy();
  fireEvent.click(within(row).getByRole("button", { name: "Next week" }));
  expect(within(row).getByText("Week of 2 Nov")).toBeTruthy();
  fireEvent.click(within(row).getByRole("button", { name: "Today" }));
  expect(within(row).getByText("Week of 19 Oct")).toBeTruthy();
});
