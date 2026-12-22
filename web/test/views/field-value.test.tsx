import { cleanup, screen } from "@testing-library/react";
import { afterEach, expect, it } from "vite-plus/test";

import { FieldValueView } from "../../src/components/fields/field-value-view.tsx";
import { field, mount } from "./fixtures.tsx";

afterEach(cleanup);

it("renders every field type, exact dates, resolved titles, lists and raw YAML", async () => {
  const { container } = mount(
    <>
      <FieldValueView field={field("caption", "text")} value="Plain text" today="2026-10-20" />
      <FieldValueView field={field("score", "number")} value={42} today="2026-10-20" />
      <FieldValueView field={field("when", "date")} value="2026-10-18" today="2026-10-20" />
      <FieldValueView field={field("phase", "enum")} value="Second" today="2026-10-20" />
      <FieldValueView field={field("checked", "boolean")} value={true} today="2026-10-20" />
      <FieldValueView
        field={field("reference", "link")}
        value="[[alpha]]"
        today="2026-10-20"
        targets={[{ id: "shelves/alpha.md", slug: "alpha", title: "Target title" }]}
      />
      <FieldValueView field={field("tags", "list")} value={["One", "Two"]} today="2026-10-20" />
      <FieldValueView
        field={field("nested", "text")}
        value={{ raw: "key: value" }}
        today="2026-10-20"
      />
      <FieldValueView field={field("absent", "text")} value={null} today="2026-10-20" />
    </>,
  );

  expect(await screen.findByText("Plain text")).toBeTruthy();
  expect(screen.getByText("42")).toBeTruthy();
  expect(screen.getByText("2 days ago").getAttribute("datetime")).toBe("2026-10-18");
  expect(screen.getByText("Second").closest("[data-enum-value]")).toBeTruthy();
  expect(screen.getByRole("checkbox").hasAttribute("disabled")).toBe(true);
  expect(screen.getByRole("checkbox").getAttribute("aria-checked")).toBe("true");
  expect(screen.getByRole("link", { name: "Target title" }).getAttribute("href")).toBe(
    "/items/shelves/alpha.md",
  );
  expect(screen.getByText("One").getAttribute("data-slot")).toBe("badge");
  expect(screen.getByText("Two")).toBeTruthy();
  expect(container.querySelector("pre")?.textContent).toBe("key: value");
  expect(screen.getByLabelText("Empty")).toBeTruthy();
});

it("resolves wikilinks inside mixed text and list values while preserving plain text", async () => {
  const targets = [{ id: "shelves/alpha.md", slug: "alpha", title: "Alpha title" }];

  const { container } = mount(
    <>
      <FieldValueView
        field={field("caption", "text")}
        value="Before [[ALPHA]] and [[SHELVES/ALPHA.md#Part|Alias]] after [[missing]]."
        today="2026-10-20"
        targets={targets}
      />
      <FieldValueView
        field={field("tags", "list")}
        value={["With [[alpha]]", "Plain *text*"]}
        today="2026-10-20"
        targets={targets}
      />
      <FieldValueView
        field={field("other", "list")}
        value="Scalar [[alpha]]"
        today="2026-10-20"
        targets={targets}
      />
    </>,
  );

  const links = await screen.findAllByRole("link");
  expect(links.map((link) => link.textContent)).toEqual([
    "Alpha title",
    "Alias",
    "Alpha title",
    "Alpha title",
  ]);
  expect(links.every((link) => link.getAttribute("href") === "/items/shelves/alpha.md")).toBe(true);
  expect(container.textContent).toBe(
    "Before Alpha title and Alias after missing.With Alpha titlePlain *text*Scalar Alpha title",
  );
  expect(screen.getByLabelText("Unresolved link").classList.contains("text-destructive")).toBe(
    true,
  );
  expect(container.querySelector("em")).toBeNull();
});

it("offers mail and copy actions for valid text addresses only", async () => {
  mount(
    <>
      <FieldValueView
        compact
        field={field("email", "text")}
        value="ada+work@example.org"
        today="2026-12-14"
      />
      <FieldValueView
        compact
        field={field("email", "text")}
        value="not an address"
        today="2026-12-14"
      />
    </>,
  );

  expect((await screen.findByRole("link")).getAttribute("href")).toBe(
    "mailto:ada%2Bwork@example.org",
  );
  expect(screen.getByRole("button", { name: "Copy ada+work@example.org" })).toBeTruthy();
  expect(screen.getByText("not an address")).toBeTruthy();
});
