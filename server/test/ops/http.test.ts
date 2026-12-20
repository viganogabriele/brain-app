import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
  ApiErrorSchema,
  CreateItemRequestSchema,
  SetFieldRequestSchema,
  WriteResultSchema,
  WriteSourceRequestSchema,
} from "@brain/shared";
import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { loadConfig } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { readLog } from "../../src/git/log.ts";
import { createApp } from "../../src/http/app.ts";
import { registerOpsRoutes } from "../../src/http/routes/ops.ts";
import { localSyncStatus } from "../../src/sync/status.ts";
import { git, openFixture } from "./helpers.ts";

import type { OpsFixture } from "./helpers.ts";

const RequestBodySchema = z.union([
  SetFieldRequestSchema.partial(),
  CreateItemRequestSchema.partial(),
  WriteSourceRequestSchema.partial(),
  z.record(z.string(), z.json()),
  z.literal("not json"),
]);

type RequestBody = z.infer<typeof RequestBodySchema>;

let fixture: OpsFixture;
let app: ReturnType<typeof createApp>;

beforeEach(async () => {
  fixture = await openFixture();
  app = createApp({
    config: loadConfig({ VAULT_PATH: fixture.root, TZ: "UTC" }),
    index: fixture.index,
    hub: new EventHub(),
    sync: localSyncStatus(false),
    readLog,
    register: (hono) =>
      registerOpsRoutes(hono, { root: fixture.root, index: fixture.index, queue: fixture.queue }),
  });
});

afterEach(async () => fixture.cleanup());

it("stores Markdown verbatim and refuses duplicate names", async () => {
  const input = {
    name: "Uptime Kuma.md",
    category: "PC",
    content: "# Uptime Kuma\r\n\r\n- [ ] Configure\r\n",
  };

  const response = await post("create-document", input);
  expect(response.status).toBe(200);
  const path = "documents/pc/uptime-kuma.md";
  expect(WriteResultSchema.parse(await response.json()).path).toBe(path);
  expect((await post("create-document", { ...input, content: "replacement" })).status).toBe(422);
  expect(fixture.index.file(path)?.content).toBe(input.content);
});

it("refuses private documents without private mode and existing target directories", async () => {
  const privateResponse = await post("create-document", {
    name: "Secret.md",
    category: "pc",
    content: "---\nprivate: true\n---\n\nHidden\n",
  });

  await expectError(privateResponse, 403, "readonly");

  await mkdir(join(fixture.root, "documents/pc/occupied.md"), { recursive: true });

  const dirResponse = await post("create-document", {
    name: "occupied.md",
    category: "pc",
    content: "# Occupied\n",
  });

  await expectError(dirResponse, 422, "invalid");
});

const TASK = "tasks/send-meetup-questions.md";

function post(route: string, body: RequestBody, query = "") {
  return app.request(`/api/ops/${route}${query}`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: body === "not json" ? body : JSON.stringify(body),
  });
}

async function expectError(response: Response, status: number, code: string) {
  expect(response.status).toBe(status);
  const body = ApiErrorSchema.parse(await response.json());
  expect(body.error.code).toBe(code);
  expect(body.error.message.length).toBeGreaterThan(0);

  return body.error.message;
}

describe("POST /api/ops/set-field", () => {
  it("answers a WriteResult and makes one commit", async () => {
    const response = await post("set-field", {
      path: TASK,
      key: "done",
      value: true,
      baseHash: await fixture.hash(TASK),
    });

    expect(response.status).toBe(200);
    const result = WriteResultSchema.parse(await response.json());
    expect(result).toEqual({
      commit: await fixture.head(),
      path: TASK,
      hash: await fixture.hash(TASK),
    });
    expect(await git(fixture.root, ["log", "-1", "--format=%B"])).toBe(`app: setField ${TASK}\n\n`);
    expect(await fixture.status()).toBe("");
  });

  it("answers the errors of SPEC §6 with ApiError bodies", async () => {
    const baseHash = await fixture.hash(TASK);
    const head = await fixture.head();
    await expectError(
      await post("set-field", { path: TASK, key: "done", value: true, baseHash: "0".repeat(64) }),
      409,
      "conflict",
    );
    expect(
      await expectError(
        await post("set-field", {
          path: "gatherings/river-city-meetup-2026.md",
          key: "kind",
          value: "party",
          baseHash: await fixture.hash("gatherings/river-city-meetup-2026.md"),
        }),
        422,
        "invalid",
      ),
    ).toMatch(/kind: "party" is not one of meetup, workshop, conference/);
    await expectError(
      await post("set-field", { path: TASK, key: "due", value: "soon", baseHash }),
      422,
      "invalid",
    );
    await expectError(
      await post("set-field", { path: TASK, key: "bad key", value: "x", baseHash }),
      422,
      "invalid",
    );
    await expectError(
      await post("set-field", {
        path: "contacts/marta-quiroga.md",
        key: "name",
        value: null,
        baseHash: await fixture.hash("contacts/marta-quiroga.md"),
      }),
      422,
      "invalid",
    );
    await expectError(
      await post("set-field", {
        path: "notes/manifesto.md",
        key: "title",
        value: "x",
        baseHash: await fixture.hash("notes/manifesto.md"),
      }),
      403,
      "readonly",
    );
    await expectError(
      await post("set-field", { path: "nothing.md", key: "a", value: "x", baseHash }),
      404,
      "not-found",
    );
    await expectError(
      await post("set-field", {
        path: "journal/diary.md",
        key: "mood",
        value: "x",
        baseHash: await fixture.hash("journal/diary.md"),
      }),
      404,
      "not-found",
    );
    expect(await fixture.head()).toBe(head);
    expect(await fixture.status()).toBe("");
  });

  it("honours ?private=1 for private items", async () => {
    const path = "journal/diary.md";

    const response = await post(
      "set-field",
      { path, key: "mood", value: "calm", baseHash: await fixture.hash(path) },
      "?private=1",
    );

    expect(response.status).toBe(200);
    expect(await fixture.read(path)).toContain("mood: calm");
  });

  it("answers 400 for malformed requests", async () => {
    await expectError(await post("set-field", "not json"), 400, "bad-request");
    await expectError(await post("set-field", { path: TASK, key: "done" }), 400, "bad-request");
    await expectError(
      await post("set-field", { path: TASK, key: "done", value: { a: 1 }, baseHash: "x" }),
      400,
      "bad-request",
    );
    await expectError(
      await post(
        "set-field",
        { path: TASK, key: "done", value: true, baseHash: "x" },
        "?private=2",
      ),
      400,
      "bad-request",
    );
  });

  it("does not answer GET", async () => {
    expect((await app.request("/api/ops/set-field")).status).toBe(404);
  });
});

describe("POST /api/ops/create-item", () => {
  it("answers a WriteResult for the new file", async () => {
    const response = await post("create-item", {
      collection: "tasks",
      fields: { title: "Call the florist", due: "2026-11-03" },
    });

    expect(response.status).toBe(200);
    const result = WriteResultSchema.parse(await response.json());
    expect(result.path).toBe("tasks/call-the-florist.md");
    expect(result.hash).toBe(await fixture.hash("tasks/call-the-florist.md"));
    expect(await git(fixture.root, ["log", "-1", "--format=%B"])).toBe(
      "app: createItem tasks/call-the-florist.md\n\n",
    );
  });

  it("answers the refusals", async () => {
    const head = await fixture.head();
    await expectError(
      await post("create-item", { collection: "nowhere", fields: { title: "x" } }),
      404,
      "not-found",
    );
    await expectError(
      await post("create-item", { collection: "tasks", fields: { title: "" } }),
      422,
      "invalid",
    );
    await expectError(
      await post("create-item", { collection: "tasks", fields: { title: "Sourdough" } }),
      422,
      "invalid",
    );
    await expectError(
      await post("create-item", { collection: "gatherings", fields: { title: "No date" } }),
      422,
      "invalid",
    );
    await expectError(await post("create-item", { collection: "tasks" }), 400, "bad-request");
    expect(await fixture.head()).toBe(head);
    expect(await fixture.status()).toBe("");
  });
});

describe("POST /api/ops/write-source", () => {
  it("answers a WriteResult", async () => {
    const response = await post("write-source", {
      path: "notes/scratch.md",
      content: "Fresh words.\n",
      baseHash: await fixture.hash("notes/scratch.md"),
    });

    expect(response.status).toBe(200);
    expect(WriteResultSchema.parse(await response.json()).hash).toBe(
      await fixture.hash("notes/scratch.md"),
    );
    expect(await fixture.read("notes/scratch.md")).toBe("Fresh words.\n");
  });

  it("answers the refusals", async () => {
    const head = await fixture.head();
    const path = "contacts/marta-quiroga.md";
    const baseHash = await fixture.hash(path);
    await expectError(
      await post("write-source", { path, content: "x\n", baseHash: "0".repeat(64) }),
      409,
      "conflict",
    );
    await expectError(
      await post("write-source", { path, content: "---\nname: [broken\n---\n", baseHash }),
      422,
      "invalid",
    );
    await expectError(
      await post("write-source", {
        path: "notes/manifesto.md",
        content: "x\n",
        baseHash: await fixture.hash("notes/manifesto.md"),
      }),
      403,
      "readonly",
    );
    await expectError(
      await post("write-source", { path: "journal/diary.md", content: "x\n", baseHash: "x" }),
      404,
      "not-found",
    );
    await expectError(await post("write-source", { path }), 400, "bad-request");
    expect(await fixture.head()).toBe(head);
    expect(await fixture.status()).toBe("");
  });
});

it("answers 423 while writes are blocked", async () => {
  const { queue } = fixture;

  const blockedApp = createApp({
    config: loadConfig({ VAULT_PATH: fixture.root, TZ: "UTC" }),
    index: fixture.index,
    hub: new EventHub(),
    sync: localSyncStatus(false),
    readLog,
    register: (hono) =>
      registerOpsRoutes(hono, {
        root: fixture.root,
        index: fixture.index,
        queue: {
          get blocked() {
            return true;
          },
          pull: () => queue.pull(),
          push: () => queue.push(),
          runAtomic: (label, job) => queue.runAtomic(label, job),
        },
      }),
  });

  const head = await fixture.head();

  const response = await blockedApp.request("/api/ops/set-field", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      path: TASK,
      key: "done",
      value: true,
      baseHash: await fixture.hash(TASK),
    }),
  });

  await expectError(response, 423, "sync-blocked");
  expect(await fixture.head()).toBe(head);
  expect(await fixture.status()).toBe("");
});
