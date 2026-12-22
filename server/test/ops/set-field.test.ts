import { chmod, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { expectOk, git, openFixture, PRIVATE, PUBLIC } from "./helpers.ts";

import type { WritableValue } from "@brain/shared";

import type { OpsFixture } from "./helpers.ts";

let fixture: OpsFixture;

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(async () => fixture.cleanup());

const CASES: Array<{
  name: string;
  path: string;
  key: string;
  value: WritableValue;
  from: string;
  to: string;
}> = [
  {
    name: "text containing a colon and a space",
    path: "tasks/send-meetup-questions.md",
    key: "title",
    value: "Send: the questions",
    from: "title: Send questions for the meetup\n",
    to: 'title: "Send: the questions"\n',
  },
  {
    name: "plain text",
    path: "contacts/marta-quiroga.md",
    key: "role",
    value: "Director of data",
    from: "role: Head of data\n",
    to: "role: Director of data\n",
  },
  {
    name: "number",
    path: "gatherings/river-city-meetup-2026.md",
    key: "attendance",
    value: 55,
    from: "attendance: 40\n",
    to: "attendance: 55\n",
  },
  {
    name: "date",
    path: "tasks/send-meetup-questions.md",
    key: "due",
    value: "2026-11-01",
    from: "due: 2026-10-22\n",
    to: "due: 2026-11-01\n",
  },
  {
    name: "partial date",
    path: "reading/books/the-long-table.md",
    key: "finished",
    value: "2026-02",
    from: "finished: 2026-01\n",
    to: "finished: 2026-02\n",
  },
  {
    name: "enum",
    path: "reading/books/the-long-table.md",
    key: "status",
    value: "reading",
    from: "status: finished\n",
    to: "status: reading\n",
  },
  {
    name: "boolean",
    path: "tasks/send-meetup-questions.md",
    key: "done",
    value: true,
    from: "done: false\n",
    to: "done: true\n",
  },
  {
    name: "link list",
    path: "tasks/send-meetup-questions.md",
    key: "related",
    value: ["[[river-city-meetup-2026]]", "[[marta-quiroga]]"],
    from: 'related:\n  - "[[river-city-meetup-2026]]"\n',
    to: 'related:\n  - "[[river-city-meetup-2026]]"\n  - "[[marta-quiroga]]"\n',
  },
  {
    name: "single link",
    path: "contacts/marta-quiroga.md",
    key: "met",
    value: "[[winter-swap-2026]]",
    from: 'met: "[[river-city-meetup-2026]]"\n',
    to: 'met: "[[winter-swap-2026]]"\n',
  },
  {
    name: "null on an optional field",
    path: "tasks/send-meetup-questions.md",
    key: "due",
    value: null,
    from: "due: 2026-10-22\n",
    to: "due:\n",
  },
  {
    name: "a new key",
    path: "reading/books/the-long-table.md",
    key: "shelf",
    value: "kitchen",
    from: "finished: 2026-01\n---\n",
    to: "finished: 2026-01\nshelf: kitchen\n---\n",
  },
];

describe("setField", () => {
  for (const item of CASES) {
    it(`writes ${item.name} as exactly one commit and touches only that key`, async () => {
      const before = await fixture.read(item.path);
      expect(before).toContain(item.from);
      const commits = await fixture.commitCount();

      const result = expectOk(
        await fixture.ops.setField(
          {
            path: item.path,
            key: item.key,
            value: item.value,
            baseHash: await fixture.hash(item.path),
          },
          PUBLIC,
        ),
      );

      const after = await fixture.read(item.path);
      expect(after).toBe(before.replace(item.from, item.to));
      expect(await fixture.commitCount()).toBe(commits + 1);
      expect(result).toEqual({
        commit: await fixture.head(),
        path: item.path,
        hash: await fixture.hash(item.path),
      });
      expect(await fixture.status()).toBe("");
      const message = await git(fixture.root, ["log", "-1", "--format=%B"]);
      expect(message).toBe(`app: setField ${item.path}\n\n`);
      expect(await git(fixture.root, ["show", "--name-only", "--format=", "HEAD"])).toBe(
        `${item.path}\n`,
      );
      const detail = fixture.index.item(item.path, PRIVATE);
      expect(detail?.hash).toBe(result.hash);
      expect(detail?.source).toBe(after);
      expect(detail?.fields[item.key]).toEqual(item.value === "" ? null : item.value);
    });
  }

  it("commits with the configured identity only and adds no trailer", async () => {
    const path = "tasks/send-meetup-questions.md";

    expectOk(
      await fixture.ops.setField(
        { path, key: "done", value: true, baseHash: await fixture.hash(path) },
        PUBLIC,
      ),
    );

    const raw = await git(fixture.root, ["log", "-1", "--format=%an <%ae>%n%cn <%ce>%n%B"]);
    const configured = `${(await git(fixture.root, ["config", "user.name"])).trim()} <${(await git(fixture.root, ["config", "user.email"])).trim()}>`;
    expect(raw).toBe(`${configured}\n${configured}\napp: setField ${path}\n\n`);
    expect(raw).not.toMatch(/co-authored-by|claude|generated with|anthropic/i);
  });

  it("keeps the file mode and leaves no temporary file behind", async () => {
    const path = "tasks/send-meetup-questions.md";
    await chmod(join(fixture.root, path), 0o640);
    const mode = (await stat(join(fixture.root, path))).mode & 0o777;

    expectOk(
      await fixture.ops.setField(
        { path, key: "done", value: true, baseHash: await fixture.hash(path) },
        PUBLIC,
      ),
    );

    expect((await stat(join(fixture.root, path))).mode & 0o777).toBe(mode);
    expect(await fixture.status()).toBe("");
  });

  it("refuses a stale baseHash with 409 and changes nothing", async () => {
    const path = "tasks/send-meetup-questions.md";
    const stale = await fixture.hash(path);
    const edited = `${await fixture.read(path)}\nAdded by hand.\n`;
    await writeFile(join(fixture.root, path), edited);
    await git(fixture.root, ["commit", "-am", "external: hand edit"]);
    const head = await fixture.head();

    const result = await fixture.ops.setField(
      { path, key: "done", value: true, baseHash: stale },
      PUBLIC,
    );

    expect(result).toMatchObject({ ok: false, status: 409, error: { code: "conflict" } });
    expect(await fixture.head()).toBe(head);
    expect(await fixture.read(path)).toBe(edited);
    expect(await fixture.status()).toBe("");
  });

  it("refuses a baseHash that does not match uncommitted bytes too", async () => {
    const path = "tasks/send-meetup-questions.md";
    const stale = await fixture.hash(path);
    await writeFile(join(fixture.root, path), "---\ntitle: edited\n---\n");

    const result = await fixture.ops.setField(
      { path, key: "done", value: true, baseHash: stale },
      PUBLIC,
    );

    expect(result).toMatchObject({ ok: false, status: 409 });
    expect(await fixture.read(path)).toBe("---\ntitle: edited\n---\n");
  });

  describe("refusals leave no commit, no change and a clean clone", () => {
    const REFUSALS: Array<{
      name: string;
      path: string;
      key: string;
      value: WritableValue;
      status: number;
      code: string;
      message: RegExp;
    }> = [
      {
        name: "an enum value outside the list",
        path: "gatherings/river-city-meetup-2026.md",
        key: "kind",
        value: "party",
        status: 422,
        code: "invalid",
        message: /kind: "party" is not one of meetup, workshop, conference/,
      },
      {
        name: "a value of the wrong declared type",
        path: "tasks/send-meetup-questions.md",
        key: "due",
        value: "tomorrow",
        status: 422,
        code: "invalid",
        message: /due: Expected date/,
      },
      {
        name: "a boolean field set to text",
        path: "tasks/send-meetup-questions.md",
        key: "done",
        value: "yes",
        status: 422,
        code: "invalid",
        message: /done: Expected boolean/,
      },
      {
        name: "a required field set to null",
        path: "contacts/marta-quiroga.md",
        key: "name",
        value: null,
        status: 422,
        code: "invalid",
        message: /Missing required field "name"/,
      },
      {
        name: "a required field set to an empty string",
        path: "contacts/marta-quiroga.md",
        key: "name",
        value: "",
        status: 422,
        code: "invalid",
        message: /Missing required field "name"/,
      },
      {
        name: "a bad key",
        path: "tasks/send-meetup-questions.md",
        key: "not a key",
        value: "x",
        status: 422,
        code: "invalid",
        message: /Invalid field name/,
      },
      {
        name: "a readonly file",
        path: "notes/manifesto.md",
        key: "title",
        value: "x",
        status: 403,
        code: "readonly",
        message: /read-only|readonly/i,
      },
      {
        name: "a private item without the flag",
        path: "journal/diary.md",
        key: "mood",
        value: "x",
        status: 404,
        code: "not-found",
        message: /not found/i,
      },
      {
        name: "an unknown path",
        path: "tasks/nothing-here.md",
        key: "done",
        value: true,
        status: 404,
        code: "not-found",
        message: /not found/i,
      },
      {
        name: "a template",
        path: "tasks/_template.md",
        key: "done",
        value: true,
        status: 404,
        code: "not-found",
        message: /not found/i,
      },
      {
        name: "a path outside the vault",
        path: "../outside.md",
        key: "done",
        value: true,
        status: 404,
        code: "not-found",
        message: /not found/i,
      },
      {
        name: "a hidden path",
        path: ".brain/schema.json",
        key: "done",
        value: true,
        status: 404,
        code: "not-found",
        message: /not found/i,
      },
      {
        name: "a file that the schema ignores",
        path: "tools/check.py",
        key: "done",
        value: true,
        status: 404,
        code: "not-found",
        message: /not found/i,
      },
    ];

    for (const refusal of REFUSALS) {
      it(refusal.name, async () => {
        const head = await fixture.head();
        const commits = await fixture.commitCount();
        const bytes = await fixture.read("tasks/send-meetup-questions.md");
        const hash = await fixture.hash(refusal.path).catch(() => "0".repeat(64));

        const result = await fixture.ops.setField(
          { path: refusal.path, key: refusal.key, value: refusal.value, baseHash: hash },
          PUBLIC,
        );

        expect(result).toMatchObject({
          ok: false,
          status: refusal.status,
          error: { code: refusal.code },
        });
        expect(!result.ok && result.error.message).toMatch(refusal.message);
        expect(await fixture.head()).toBe(head);
        expect(await fixture.commitCount()).toBe(commits);
        expect(await fixture.read("tasks/send-meetup-questions.md")).toBe(bytes);
        expect(await fixture.status()).toBe("");
      });
    }

    it("a nested value", async () => {
      await fixture.seed("notes/nested.md", "---\ntitle: Nested\nmeta:\n  a: 1\n  b: 2\n---\n");
      const before = await fixture.read("notes/nested.md");
      const head = await fixture.head();

      const result = await fixture.ops.setField(
        {
          path: "notes/nested.md",
          key: "meta",
          value: "flat",
          baseHash: await fixture.hash("notes/nested.md"),
        },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 403, error: { code: "readonly" } });
      expect(await fixture.read("notes/nested.md")).toBe(before);
      expect(await fixture.head()).toBe(head);
      expect(await fixture.status()).toBe("");
    });

    it("a frontmatter that cannot be edited safely", async () => {
      const path = "notes/broken-frontmatter.md";

      const result = await fixture.ops.setField(
        { path, key: "status", value: "ready", baseHash: await fixture.hash(path) },
        PRIVATE,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      expect(await fixture.status()).toBe("");
    });

    it("a file that is not valid UTF-8", async () => {
      await writeFile(
        join(fixture.root, "notes/latin.md"),
        Buffer.from([0x2d, 0x2d, 0x2d, 0x0a, 0x61, 0x3a, 0x20, 0xe9, 0x0a, 0x2d, 0x2d, 0x2d, 0x0a]),
      );
      await git(fixture.root, ["add", "-A"]);
      await git(fixture.root, ["commit", "-m", "external: latin"]);
      await fixture.index.reload();
      const head = await fixture.head();

      const result = await fixture.ops.setField(
        {
          path: "notes/latin.md",
          key: "b",
          value: "x",
          baseHash: await fixture.hash("notes/latin.md"),
        },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422 });
      expect(await fixture.head()).toBe(head);
    });

    it("a write that changes nothing", async () => {
      const path = "tasks/send-meetup-questions.md";
      const head = await fixture.head();

      const result = await fixture.ops.setField(
        { path, key: "done", value: false, baseHash: await fixture.hash(path) },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      expect(await fixture.head()).toBe(head);
      expect(await fixture.status()).toBe("");
    });
  });

  it("only refuses problems the file did not already have", async () => {
    await fixture.seed(
      "gatherings/odd.md",
      "---\ndate: 2026-12-01\nkind: party\nplace: Hall\n---\n",
    );
    const path = "gatherings/odd.md";

    const unrelated = await fixture.ops.setField(
      { path, key: "place", value: "Square", baseHash: await fixture.hash(path) },
      PUBLIC,
    );

    expect(unrelated.ok).toBe(true);

    const fixed = await fixture.ops.setField(
      { path, key: "kind", value: "meetup", baseHash: await fixture.hash(path) },
      PUBLIC,
    );

    expect(fixed.ok).toBe(true);
  });

  it("edits a private item when private mode is on", async () => {
    const path = "journal/diary.md";

    const result = expectOk(
      await fixture.ops.setField(
        { path, key: "mood", value: "calm", baseHash: await fixture.hash(path) },
        PRIVATE,
      ),
    );

    expect(await fixture.read(path)).toMatch(/^---\nmood: calm\n---\n# Diary/);
    expect(result.path).toBe(path);
    expect(await fixture.status()).toBe("");
  });

  it("refuses a readonly file even with private mode on", async () => {
    const path = "notes/manifesto.md";

    const result = await fixture.ops.setField(
      { path, key: "title", value: "x", baseHash: await fixture.hash(path) },
      PRIVATE,
    );

    expect(result).toMatchObject({ ok: false, status: 403, error: { code: "readonly" } });
  });
});
