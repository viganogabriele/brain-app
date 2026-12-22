import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { AppTaskSchema, ItemDetailSchema } from "../shared/src/index.ts";

function vaultState() {
  const cwd = process.env.E2E_VAULT;

  if (!cwd) throw new Error("Missing isolated E2E vault");

  return {
    head: execFileSync("git", ["rev-parse", "HEAD"], { cwd, encoding: "utf8" }),
    status: execFileSync("git", ["status", "--porcelain"], { cwd, encoding: "utf8" }),
  };
}

test("reads Markdown, previews a source draft and saves inline on desktop and phone", async ({
  page,
  request,
}, testInfo) => {
  const path = "notes/garden-plan.md";
  const original = ItemDetailSchema.parse(await (await request.get(`/api/items/${path}`)).json());
  await page.goto("/notes");
  await page.getByRole("searchbox", { name: "Search notes" }).fill("Garden plan");
  await page.getByRole("button", { name: "Open note: Garden plan" }).click();
  const reader = page.getByRole("region", { name: "Note reader" });
  await expect(reader.getByRole("heading", { name: "Garden plan", exact: true })).toBeVisible();
  await expect(reader.locator(".markdown-body")).toBeVisible();
  await reader.getByRole("button", { name: "Edit source" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  const editor = reader.locator(".cm-content");
  const marker = `Source review ${testInfo.project.name}`;
  await editor.fill(`${original.source}\n\n## ${marker}\n\n**Readable Markdown**\n`);
  await reader.getByRole("button", { name: "Preview", exact: true }).click();
  await expect(reader.getByRole("heading", { name: marker, exact: true })).toBeVisible();
  await reader.getByRole("button", { name: "Source", exact: true }).click();
  await expect(editor).toContainText(marker);

  const write = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/ops/write-source") && response.request().method() === "POST",
  );

  await reader.getByRole("button", { name: "Save", exact: true }).click();
  expect((await write).status()).toBe(200);
  await expect(reader.getByRole("heading", { name: marker, exact: true })).toBeVisible();
  const saved = ItemDetailSchema.parse(await (await request.get(`/api/items/${path}`)).json());
  expect(saved.body).toContain(`## ${marker}`);
  await reader.getByRole("button", { name: "Edit source" }).click();
  await editor.fill("Discarded draft");
  await reader.getByRole("button", { name: "Cancel", exact: true }).click();
  const cancelled = ItemDetailSchema.parse(await (await request.get(`/api/items/${path}`)).json());
  expect(cancelled.hash).toBe(saved.hash);
});

test("edits all contact details in one save and keeps overview cards uniform", async ({
  page,
  request,
}, testInfo) => {
  await page.goto("/c/contacts");
  await expect(page.getByRole("button", { name: "Table", exact: true })).toHaveAttribute(
    "aria-pressed",
    "true",
  );
  await page.getByRole("button", { name: "Cards", exact: true }).click();
  await expect(page.locator("article")).toHaveCount(5);

  const sizes = await page.locator("article").evaluateAll((cards) =>
    cards.map((card) => ({
      width: card.getBoundingClientRect().width,
      height: card.getBoundingClientRect().height,
    })),
  );

  expect(new Set(sizes.map((size) => Math.round(size.height))).size).toBe(1);
  expect(new Set(sizes.map((size) => Math.round(size.width))).size).toBe(1);

  if (testInfo.project.name === "desktop")
    await page.getByRole("button", { name: "Table", exact: true }).click();
  await page.getByRole("button", { name: "Edit details: Marta Quiroga", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Edit details" });
  await dialog
    .getByRole("textbox", { name: "role", exact: true })
    .fill(`Designer · ${testInfo.project.name}`);
  await dialog
    .getByRole("textbox", { name: "company", exact: true })
    .fill(`Studio · ${testInfo.project.name}`);
  const before = vaultState();

  const write = page.waitForResponse(
    (response) =>
      response.url().endsWith("/api/ops/set-fields") && response.request().method() === "POST",
  );

  await dialog.getByRole("button", { name: "Save changes" }).click();
  expect((await write).status()).toBe(200);
  await expect(dialog).toHaveCount(0);
  expect(vaultState().head).not.toBe(before.head);

  const saved = ItemDetailSchema.parse(
    await (await request.get("/api/items/contacts/marta-quiroga.md")).json(),
  );

  expect(saved.fields).toMatchObject({
    role: `Designer · ${testInfo.project.name}`,
    company: `Studio · ${testInfo.project.name}`,
  });
  await page.getByRole("button", { name: "Edit details: Marta Quiroga", exact: true }).click();
  await dialog.getByRole("textbox", { name: "role", exact: true }).fill("Discarded role");
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  expect(
    ItemDetailSchema.parse(await (await request.get("/api/items/contacts/marta-quiroga.md")).json())
      .hash,
  ).toBe(saved.hash);
});

test("creates, edits and completes an internal task without changing the Markdown vault", async ({
  page,
  request,
}, testInfo) => {
  // The first visit compiles the Tasks page in the dev server.
  test.setTimeout(60_000);
  const title = `Native task ${testInfo.project.name} ${testInfo.repeatEachIndex}.${testInfo.retry}`;
  await page.goto("/tasks");
  await expect(page.getByRole("heading", { name: "Tasks", exact: true })).toBeVisible();
  // Files another test left behind are committed by the server first.
  await expect.poll(() => vaultState().status, { timeout: 30_000 }).toBe("");
  const before = vaultState();
  await page.getByRole("button", { name: "New task", exact: true }).first().click();
  let dialog = page.getByRole("dialog", { name: "New task", exact: true });
  await dialog.getByRole("textbox", { name: "Task title" }).fill(title);
  await dialog.getByRole("button", { name: "Due date", exact: true }).click();
  await page.getByRole("textbox", { name: "Due date value" }).fill("2026-11-01");
  await page.getByRole("button", { name: "Apply", exact: true }).click();
  await dialog.getByRole("combobox", { name: "Priority" }).click();
  await page.getByRole("option", { name: "High", exact: true }).click();
  await dialog.getByRole("textbox", { name: "Task notes" }).fill("Keep this inside Brain-app.");
  await dialog.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await page.reload();
  const row = page.locator("[data-task-row]").filter({ hasText: title });
  await expect(row).toBeVisible();
  await expect(row.getByText("High priority")).toBeVisible();

  // The title opens the task; the row's menu says it in words.
  await row.getByRole("button", { name: `Task actions: ${title}`, exact: true }).click();
  await page.getByRole("menuitem", { name: "Edit", exact: true }).click();
  dialog = page.getByRole("dialog", { name: "Edit task", exact: true });
  await dialog.getByRole("textbox", { name: "Task notes" }).fill("Updated context");
  await dialog.getByRole("button", { name: "Save task", exact: true }).click();
  await expect(row.getByText("Updated context")).toBeVisible();
  await row.getByRole("checkbox", { name: `Complete: ${title}`, exact: true }).click();
  await expect(row).toHaveCount(0);
  await page.getByRole("button", { name: /^Done/ }).click();
  await expect(row).toBeVisible();
  const tasks = AppTaskSchema.array().parse(await (await request.get("/api/tasks")).json());
  expect(tasks.find((task) => task.title === title)).toMatchObject({
    due: "2026-11-01",
    done: true,
    notes: "Updated context",
    sourcePath: null,
  });
  expect(vaultState()).toEqual(before);
});

test("focuses a page in the graph, follows its links and opens it", async ({ page }) => {
  // Software WebGL on mobile emulation can take several seconds per graph interaction.
  test.setTimeout(90_000);
  await page.goto("/graph?focus=contacts/marta-quiroga.md");
  const selected = page.getByRole("complementary", { name: "Selected page" });
  await expect(selected.getByRole("heading", { name: "Marta Quiroga" })).toBeVisible();
  const connected = selected.getByRole("list").last().getByRole("button").first();
  const name = (await connected.textContent())?.trim() ?? "";
  await connected.click();
  await expect(selected.getByRole("heading", { name, exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Contacts 5" }).click();
  await expect(page.getByRole("button", { name: "Contacts 5" })).toHaveAttribute(
    "aria-pressed",
    "false",
  );
  await selected.getByRole("link", { name: "Open page" }).click();
  await expect(page).toHaveURL(/\/items\//);
  await expect(page.getByRole("heading", { level: 1, name, exact: true })).toBeVisible();
});

test("opens a focused page from the 3D graph, which draws nothing at rest", async ({ page }) => {
  test.setTimeout(90_000);
  await page.addInitScript(`
    window.graphFrames = 0;
    const { drawElements } = WebGL2RenderingContext.prototype;
    WebGL2RenderingContext.prototype.drawElements = function (...args) {
      window.graphFrames++;
      drawElements.apply(this, args);
    };
  `);
  await page.goto("/graph?focus=contacts/marta-quiroga.md");
  const canvas = page.locator("[data-graph-3d-host] canvas");
  await expect(canvas).toBeVisible();

  const frames = () => page.evaluate<number>("window.graphFrames");

  // The flight and the impulses end, then no frame follows for a whole second.
  await expect
    .poll(
      async () => {
        const before = await frames();
        await page.waitForTimeout(1000);

        return before > 0 && (await frames()) === before;
      },
      { timeout: 45_000 },
    )
    .toBe(true);

  // The focused page sits in the middle; a click on an already selected page opens it.
  await canvas.click();
  await expect(page).toHaveURL(/\/items\/contacts\/marta-quiroga.md$/);
});

test("falls back to the flat graph when the GPU context is lost", async ({ page }) => {
  await page.goto("/graph");
  const cortex = page.locator("canvas[data-graph-cortex]");
  await expect(cortex).toBeAttached({ timeout: 20_000 });
  await page.evaluate(`
    document.querySelector("canvas[data-graph-cortex]")
      .getContext("webgl2").getExtension("WEBGL_lose_context").loseContext()
  `);
  await expect(page.locator("[data-graph-stage]")).toBeVisible();
  await expect(page.getByRole("button", { name: "3D" })).toBeDisabled();
});

test("selects graph nodes directly, cancels gestures and opens a node by double-click", async ({
  page,
}, testInfo) => {
  await page.goto("/graph?focus=contacts/marta-quiroga.md");
  // These gestures belong to the flat view; the 3D view is WebGL.
  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "2D" }).click();
  const selected = page.getByRole("complementary", { name: "Selected page" });
  const node = page.locator('[data-node-id="contacts/marta-quiroga.md"] circle');
  await expect(node).toBeVisible();
  await page.getByRole("button", { name: "Clear selection" }).click();

  if (testInfo.project.name === "phone") await node.tap();
  else await node.click();
  await expect(selected.getByRole("heading", { name: "Marta Quiroga" })).toBeVisible();

  const stage = page.locator("[data-graph-stage]");
  await stage.dispatchEvent("pointerdown", { pointerId: 42, button: 0 });
  await stage.dispatchEvent("pointercancel", { pointerId: 42 });
  await expect(selected.getByRole("heading", { name: "Marta Quiroga" })).toBeVisible();

  const cancelled = await stage.evaluate((element) => {
    const event = Object.assign(new Event("wheel", { bubbles: true, cancelable: true }), {
      deltaY: 100,
      clientX: 0,
      clientY: 0,
    });

    element.dispatchEvent(event);

    return event.defaultPrevented;
  });

  expect(cancelled).toBe(true);
  await node.dblclick();
  await expect(page).toHaveURL(/\/items\/contacts\/marta-quiroga.md$/);
});

test("moves the graph with Space and a drag, selecting nothing and not scrolling the page", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "phone", "Needs a keyboard and a mouse");
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 1280, height: 500 });
  await page.goto("/graph");
  const canvas = page.locator("[data-graph-3d-host] canvas");
  await expect(canvas).toBeVisible({ timeout: 20_000 });
  await canvas.hover();
  await page.keyboard.down("Space");
  await expect(canvas).toHaveCSS("cursor", "grab");
  await page.keyboard.up("Space");
  await expect(canvas).not.toHaveAttribute("data-space");

  await page.getByRole("group", { name: "View" }).getByRole("button", { name: "2D" }).click();
  const node = page.locator('[data-node-id="contacts/marta-quiroga.md"] circle');
  await node.hover();
  const scroll = await page.evaluate<number>("window.scrollY");
  const before = await node.boundingBox();

  if (!before) throw new Error("The page is not drawn");
  const x = before.x + before.width / 2;
  const y = before.y + before.height / 2;
  await page.keyboard.down("Space");
  await page.keyboard.down("Space");
  await page.mouse.down();
  await page.mouse.up();
  await page.mouse.down();
  await page.mouse.move(x + 30, y + 20);
  await page.mouse.up();
  await page.keyboard.up("Space");
  const after = await node.boundingBox();
  expect(after?.x).toBeCloseTo(before.x + 30, 0);
  expect(after?.y).toBeCloseTo(before.y + 20, 0);
  expect(await page.evaluate<number>("window.scrollY")).toBe(scroll);
  await expect(page.getByRole("complementary", { name: "Selected page" })).toBeHidden();
});

test("keeps main views and custom controls within narrow and wide screens", async ({
  page,
}, testInfo) => {
  test.skip(testInfo.project.name === "phone", "Breakpoints are exercised by the desktop project");
  test.setTimeout(180_000);

  for (const width of [320, 390, 768, 1280]) {
    await page.setViewportSize({ width, height: 844 });

    for (const path of [
      "/",
      "/notes",
      "/c/contacts",
      "/c/gatherings",
      "/c/books",
      "/tasks",
      "/graph",
    ]) {
      await page.goto(path);
      await expect(page.locator("main h1").first()).toBeVisible();

      if (path === "/c/books") {
        await expect(page.locator("[data-board-lane]").first()).toBeVisible();
        // Reproduce the containing block present during the page transition, even on fast runners.
        await page.locator("main.app-main").evaluate((main) => {
          main.style.position = "relative";
        });
      }

      const overflow = await page
        .locator("main.app-main")
        .first()
        .evaluate((viewport) => viewport.scrollWidth - viewport.clientWidth);

      expect(overflow, `${path} at ${width}px`).toBeLessThanOrEqual(1);
      await expect(
        page.locator(
          "details, input[type=date], input[type=number], input[type=checkbox]:not([aria-hidden=true]), select:not([aria-hidden=true])",
        ),
      ).toHaveCount(0);
    }

    await page.goto("/items/contacts/marta-quiroga.md");
    await page.getByRole("button", { name: "Edit details: Marta Quiroga", exact: true }).click();
    const dialog = page.getByRole("dialog", { name: "Edit details" });
    expect(
      await dialog.evaluate((node) => node.scrollWidth - node.clientWidth),
    ).toBeLessThanOrEqual(1);
    await dialog.getByRole("button", { name: "Cancel", exact: true }).click();
  }
});

test("organizes tasks in named lists, moves them and preserves tasks when deleting a list", async ({
  page,
}, testInfo) => {
  const listName = `Casa ${testInfo.project.name}`;
  const taskName = `Water plants ${testInfo.project.name}`;
  await page.goto("/tasks");
  await page.getByRole("button", { name: "+ New list", exact: true }).click();
  await page.getByRole("textbox", { name: "List name" }).fill(listName);
  await page.getByRole("button", { name: "Create list", exact: true }).click();
  const section = page.getByRole("region", { name: listName, exact: true });
  await expect(section).toBeVisible();
  await page.getByRole("button", { name: "New task", exact: true }).first().click();
  const dialog = page.getByRole("dialog", { name: "New task", exact: true });
  await expect(dialog.getByRole("combobox", { name: "Task list" })).toContainText(listName);
  await dialog.getByRole("textbox", { name: "Task title" }).fill(taskName);
  await dialog.getByRole("button", { name: "Create task", exact: true }).click();
  await expect(section.getByText(taskName, { exact: true })).toBeVisible();
  await page.reload();
  await expect(section.getByText(taskName, { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Rename list", exact: true }).click();
  await page.getByRole("textbox", { name: "List name" }).fill(`${listName} renamed`);
  await page.getByRole("button", { name: "Save list", exact: true }).click();
  await expect(page.getByRole("region", { name: `${listName} renamed` })).toBeVisible();
  await page.getByRole("button", { name: "Delete list", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete", exact: true }).click();
  const inbox = page.getByRole("region", { name: "Inbox", exact: true });
  await expect(inbox.getByText(taskName, { exact: true })).toBeVisible();
});

test("opens note folders from the real vault hierarchy and remembers the selected note in the URL", async ({
  page,
}) => {
  await page.goto("/notes");
  const library = page.getByRole("complementary", { name: "Note library" });
  const folder = library.getByRole("button", { name: /^notes\s*\d/ });
  await expect(folder).toHaveAttribute("aria-expanded", "false");
  await folder.click();
  await expect(folder).toHaveAttribute("aria-expanded", "true");
  await library.getByRole("button", { name: "Open note: Garden plan", exact: true }).click();
  await expect(page).toHaveURL(/note=notes%2Fgarden-plan.md/);
  await page.reload();
  await expect(
    page
      .getByRole("region", { name: "Note reader" })
      .getByRole("heading", { name: "Garden plan", exact: true }),
  ).toBeVisible();
});

test("keeps a source draft across both visibility switches", async ({ page }) => {
  await page.goto("/items/notes/garden-plan.md");
  await page.getByRole("button", { name: "Edit source", exact: true }).click();
  const editor = page.locator(".cm-content");
  await editor.fill("Unsaved privacy toggle draft");
  await page.route("**/api/items/**", async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 150));
    await route.continue();
  });

  for (const expected of ["true", "false"]) {
    await page.getByRole("switch", { name: "Show private files" }).click();
    await expect(page.getByRole("switch", { name: "Show private files" })).toHaveAttribute(
      "aria-checked",
      expected,
    );
    await expect(editor).toContainText("Unsaved privacy toggle draft");
    await expect(page.getByRole("button", { name: "Save", exact: true })).toBeVisible();
  }

  await page.getByRole("button", { name: "Cancel", exact: true }).click();
});
