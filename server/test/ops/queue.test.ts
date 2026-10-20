import { readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";
import { z } from "zod";

import { GitQueue } from "../../src/git/queue.ts";
import { repos, command, save } from "../git/repos.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { createOpsService } from "../../src/ops/service.ts";
import { expectOk, git, openFixture, PUBLIC, sha256 } from "./helpers.ts";

import type { OpsQueue } from "../../src/ops/service.ts";

import type { OpsFixture } from "./helpers.ts";

const PATH = "tasks/send-meetup-questions.md";

describe("one operation at a time", () => {
  let fixture: OpsFixture;

  beforeEach(async () => {
    fixture = await openFixture();
  });

  afterEach(async () => fixture.cleanup());

  it("two setField calls on the same file with the same baseHash: one wins, the other gets 409", async () => {
    const baseHash = await fixture.hash(PATH);
    const commits = await fixture.commitCount();

    const results = await Promise.all([
      fixture.ops.setField({ path: PATH, key: "done", value: true, baseHash }, PUBLIC),
      fixture.ops.setField({ path: PATH, key: "due", value: "2026-12-24", baseHash }, PUBLIC),
    ]);

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok && result.status === 409)).toHaveLength(1);
    expect(await fixture.commitCount()).toBe(commits + 1);
    expect(await fixture.status()).toBe("");
    const content = await fixture.read(PATH);
    expect(content.includes("done: true") !== content.includes("due: 2026-12-24")).toBe(true);
  });

  it("parallel calls in rounds, each round sharing one hash, never interleave", async () => {
    const results = [];

    for (let round = 0; round < 3; round++) {
      const baseHash = await fixture.hash(PATH);

      results.push(
        ...(await Promise.all(
          Array.from({ length: 5 }, (_, n) =>
            fixture.ops.setField({ path: PATH, key: `k${round}${n}`, value: n, baseHash }, PUBLIC),
          ),
        )),
      );
    }

    expect(results.filter((result) => result.ok)).toHaveLength(3);
    expect(results.filter((result) => !result.ok && result.status === 409)).toHaveLength(12);
    expect(await fixture.status()).toBe("");
  });

  it("calls on different files all succeed, one commit each", async () => {
    const commits = await fixture.commitCount();

    const paths = [
      "tasks/return-borrowed-book.md",
      "tasks/plan-a-reading-group.md",
      "tasks/book-hall-for-swap.md",
    ];

    const results = await Promise.all(
      paths.map(async (path) =>
        fixture.ops.setField(
          { path, key: "due", value: "2026-12-31", baseHash: await fixture.hash(path) },
          PUBLIC,
        ),
      ),
    );

    expect(results.every((result) => result.ok)).toBe(true);
    expect(await fixture.commitCount()).toBe(commits + 3);
    expect(await fixture.status()).toBe("");
  });

  it("keeps a queued sync operation behind the complete file write and commit", async () => {
    let interleaving: Promise<void> | undefined;
    let observed: { head: string; content: string } | undefined;

    const ops = createOpsService({
      root: fixture.root,
      index: fixture.index,
      queue: {
        get blocked() {
          return fixture.queue.blocked;
        },
        pull: () => fixture.queue.pull(),
        push: () => fixture.queue.push(),
        runAtomic: (label, job) =>
          fixture.queue.runAtomic(label, async (transaction) => {
            interleaving = fixture.queue.run("sync tick", async () => {
              observed = {
                head: await fixture.head(),
                content: await fixture.read(PATH),
              };
            });

            return job(transaction);
          }),
      },
    });

    const result = expectOk(
      await ops.setField(
        { path: PATH, key: "done", value: true, baseHash: await fixture.hash(PATH) },
        PUBLIC,
      ),
    );

    await interleaving;
    expect(observed).toEqual({ head: result.commit, content: await fixture.read(PATH) });
    expect(observed?.content).toContain("done: true");
  });

  it("serialises createItem with the same title: one creates, the other is refused", async () => {
    const commits = await fixture.commitCount();

    const results = await Promise.all([
      fixture.ops.createItem({ collection: "tasks", fields: { title: "Same title" } }, PUBLIC),
      fixture.ops.createItem({ collection: "tasks", fields: { title: "Same title" } }, PUBLIC),
    ]);

    expect(results.filter((result) => result.ok)).toHaveLength(1);
    expect(results.filter((result) => !result.ok && result.status === 422)).toHaveLength(1);
    expect(await fixture.commitCount()).toBe(commits + 1);
  });
});

describe("when the commit fails", () => {
  let fixture: OpsFixture;

  beforeEach(async () => {
    fixture = await openFixture({
      queue: (queue): OpsQueue => ({
        get blocked() {
          return queue.blocked;
        },
        pull: () => queue.pull(),
        push: () => queue.push(),
        runAtomic: (label, job) =>
          queue.runAtomic(label, (transaction) =>
            job({
              ...transaction,
              commitPaths: async (paths) => {
                await git(fixture.root, ["add", "--", ...paths]);

                throw new Error("disk full");
              },
            }),
          ),
      }),
    });
  });

  afterEach(async () => fixture.cleanup());

  it("restores the previous bytes, unstages, and answers 500", async () => {
    const before = await fixture.read(PATH);
    const head = await fixture.head();

    const result = await fixture.ops.setField(
      { path: PATH, key: "done", value: true, baseHash: await fixture.hash(PATH) },
      PUBLIC,
    );

    expect(result).toMatchObject({ ok: false, status: 500, error: { code: "internal" } });
    expect(await fixture.read(PATH)).toBe(before);
    expect(await fixture.head()).toBe(head);
    expect(await fixture.status()).toBe("");
  });

  it("removes a file createItem had just written", async () => {
    const head = await fixture.head();

    const result = await fixture.ops.createItem(
      { collection: "tasks", fields: { title: "Doomed" } },
      PUBLIC,
    );

    expect(result).toMatchObject({ ok: false, status: 500 });
    expect(await fixture.head()).toBe(head);
    expect(await fixture.status()).toBe("");
  });
});

describe("when the queue blocks after pull", () => {
  let fixture: OpsFixture;

  beforeEach(async () => {
    fixture = await openFixture({
      queue: (queue): OpsQueue => ({
        get blocked() {
          return false;
        },
        pull: () => queue.pull(),
        push: () => queue.push(),
        runAtomic: async () => {
          throw Object.assign(new Error("sync conflict"), { status: 423 });
        },
      }),
    });
  });

  afterEach(async () => fixture.cleanup());

  it("returns sync-blocked instead of surfacing an internal error", async () => {
    const before = await fixture.read(PATH);

    const result = await fixture.ops.setField(
      { path: PATH, key: "done", value: true, baseHash: await fixture.hash(PATH) },
      PUBLIC,
    );

    expect(result).toMatchObject({ ok: false, status: 423, error: { code: "sync-blocked" } });
    expect(await fixture.read(PATH)).toBe(before);
    expect(await fixture.status()).toBe("");
  });
});

describe("with a remote", () => {
  let repo: Awaited<ReturnType<typeof repos>>;
  let index: VaultIndex;
  let queue: GitQueue;
  let ops: ReturnType<typeof createOpsService>;

  async function open() {
    index = await VaultIndex.open(repo.root, {
      timezone: "UTC",
      checkRunner: { run: async () => [] },
    });
    queue = new GitQueue({ root: repo.root, author: null, remote: "origin" });
    ops = createOpsService({ root: repo.root, index, queue });
  }

  const hashOf = async (path: string) => sha256(await readFile(join(repo.root, path), "utf8"));

  beforeEach(async () => {
    repo = await repos();
    await open();
  });

  afterEach(async () => {
    await queue.run("settle", async () => {});
    index.close();
    await repo.cleanup();
  });

  it("pushes the commit without making the response wait for it", async () => {
    const result = expectOk(
      await ops.setField(
        { path: PATH, key: "done", value: true, baseHash: await hashOf(PATH) },
        PUBLIC,
      ),
    );

    await queue.run("after push", async () => {});
    expect((await command(repo.remote, ["rev-parse", "main"])).trim()).toBe(result.commit);
  });

  it("pulls first: a file changed on the laptop is seen, so a stale hash is a 409", async () => {
    const stale = await hashOf(PATH);
    const content = `${await readFile(join(repo.root, PATH), "utf8")}\nFrom the laptop.\n`;
    await command(repo.laptop, ["pull"]);
    await save(repo.laptop, PATH, content);
    await command(repo.laptop, ["push"]);

    const result = await ops.setField(
      { path: PATH, key: "done", value: true, baseHash: stale },
      PUBLIC,
    );

    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(await readFile(join(repo.root, PATH), "utf8")).toBe(content);
    expect(await hashOf(PATH)).toBe(sha256(content));
  });

  it("uses readonly rules pulled with the write instead of stale indexed rules", async () => {
    const schemaPath = ".brain/schema.json";

    const schema = z
      .record(z.string(), z.json())
      .parse(JSON.parse(await readFile(join(repo.laptop, schemaPath), "utf8")));

    schema.readonly = ["notes/**"];
    await save(repo.laptop, schemaPath, `${JSON.stringify(schema, null, 2)}\n`);
    await command(repo.laptop, ["push"]);
    const path = "notes/scratch.md";
    const baseHash = await hashOf(path);
    const before = await readFile(join(repo.root, path), "utf8");

    const result = await ops.setField({ path, key: "title", value: "Changed", baseHash }, PUBLIC);

    expect(result).toMatchObject({ ok: false, status: 403, error: { code: "readonly" } });
    expect(await readFile(join(repo.root, path), "utf8")).toBe(before);
    expect(await command(repo.root, ["status", "--porcelain=v1", "--untracked-files=all"])).toBe(
      "",
    );
  });

  it("answers 423 while a sync conflict blocks writes, and changes nothing", async () => {
    await writeFile(join(repo.root, "entry.md"), "server\n");
    await queue.commitPaths(["entry.md"], "app: server edit");
    await save(repo.laptop, "entry.md", "laptop\n");
    await command(repo.laptop, ["push"]);
    expect(await queue.pull()).toEqual({ ok: false });
    expect(queue.blocked).toBe(true);
    const head = (await command(repo.root, ["rev-parse", "HEAD"])).trim();
    const before = await readFile(join(repo.root, PATH), "utf8");

    const results = [
      await ops.setField(
        { path: PATH, key: "done", value: true, baseHash: await hashOf(PATH) },
        PUBLIC,
      ),
      await ops.createItem({ collection: "tasks", fields: { title: "Blocked" } }, PUBLIC),
      await ops.writeSource({ path: PATH, content: "x\n", baseHash: await hashOf(PATH) }, PUBLIC),
    ];

    for (const result of results) {
      expect(result).toMatchObject({ ok: false, status: 423, error: { code: "sync-blocked" } });
    }

    expect((await command(repo.root, ["rev-parse", "HEAD"])).trim()).toBe(head);
    expect(await readFile(join(repo.root, PATH), "utf8")).toBe(before);
    expect(await command(repo.root, ["status", "--porcelain=v1", "--untracked-files=all"])).toBe(
      "",
    );
  });

  it("refuses the write when pulling from the configured remote fails", async () => {
    await command(repo.root, ["remote", "set-url", "origin", join(repo.dir, "gone.git")]);
    const before = await readFile(join(repo.root, PATH), "utf8");
    const head = (await command(repo.root, ["rev-parse", "HEAD"])).trim();

    const result = await ops.setField(
      { path: PATH, key: "done", value: true, baseHash: await hashOf(PATH) },
      PUBLIC,
    );

    expect(result).toMatchObject({ ok: false, status: 423, error: { code: "sync-blocked" } });
    expect(await readFile(join(repo.root, PATH), "utf8")).toBe(before);
    expect((await command(repo.root, ["rev-parse", "HEAD"])).trim()).toBe(head);
    expect(await command(repo.root, ["status", "--porcelain=v1", "--untracked-files=all"])).toBe(
      "",
    );
    expect(queue.blocked).toBe(false);
  });
});
