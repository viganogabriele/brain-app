import { writeFile } from "node:fs/promises";
import { join } from "node:path";

import { afterEach, beforeEach, describe, expect, it } from "vite-plus/test";

import { expectOk, git, openFixture, PRIVATE, PUBLIC } from "./helpers.ts";

import type { OpsFixture } from "./helpers.ts";

let fixture: OpsFixture;

beforeEach(async () => {
  fixture = await openFixture();
});

afterEach(async () => fixture.cleanup());

const PATH = "contacts/marta-quiroga.md";

describe("writeSource", () => {
  it("writes the content exactly as given, as one commit", async () => {
    const content =
      "---\r\nname: Marta Quiroga\r\ncompany: Lumen Labs\r\n---\r\n\r\n  Hand typed, with CRLF and trailing spaces.  \r\n";

    const commits = await fixture.commitCount();

    const result = expectOk(
      await fixture.ops.writeSource(
        { path: PATH, content, baseHash: await fixture.hash(PATH) },
        PUBLIC,
      ),
    );

    expect(await fixture.read(PATH)).toBe(content);
    expect(result).toEqual({
      commit: await fixture.head(),
      path: PATH,
      hash: await fixture.hash(PATH),
    });
    expect(await fixture.commitCount()).toBe(commits + 1);
    expect(await git(fixture.root, ["log", "-1", "--format=%B"])).toBe(
      `app: writeSource ${PATH}\n\n`,
    );
    expect(await git(fixture.root, ["show", "--name-only", "--format=", "HEAD"])).toBe(`${PATH}\n`);
    expect(await fixture.status()).toBe("");
    expect(fixture.index.item(PATH, PRIVATE)?.hash).toBe(result.hash);
  });

  it("writes a note that has no frontmatter", async () => {
    const path = "notes/scratch.md";

    expectOk(
      await fixture.ops.writeSource(
        { path, content: "Just words.\n", baseHash: await fixture.hash(path) },
        PUBLIC,
      ),
    );

    expect(await fixture.read(path)).toBe("Just words.\n");
  });

  it("refuses a stale baseHash with 409 and changes nothing", async () => {
    const stale = await fixture.hash(PATH);
    const edited = `${await fixture.read(PATH)}\nAnother line.\n`;
    await writeFile(join(fixture.root, PATH), edited);
    await git(fixture.root, ["commit", "-am", "external: edit"]);
    const head = await fixture.head();

    const result = await fixture.ops.writeSource(
      { path: PATH, content: "Overwrite\n", baseHash: stale },
      PUBLIC,
    );

    expect(result).toMatchObject({ ok: false, status: 409, error: { code: "conflict" } });
    expect(await fixture.read(PATH)).toBe(edited);
    expect(await fixture.head()).toBe(head);
    expect(await fixture.status()).toBe("");
  });

  describe("refusals leave no commit, no change and a clean clone", () => {
    const REFUSALS: Array<{ name: string; content: string; message: RegExp }> = [
      {
        name: "a frontmatter that does not close",
        content: "---\nname: Marta Quiroga\nrole: Head of data\n\nNo closing line.\n",
        message: /frontmatter|---/i,
      },
      {
        name: "a frontmatter that is not a mapping",
        content: "---\n- one\n- two\n---\nBody\n",
        message: /./,
      },
      {
        name: "a missing required field",
        content: "---\nrole: Head of data\ncompany: Lumen Labs\n---\nBody\n",
        message: /Missing required field "name"/,
      },
    ];

    for (const refusal of REFUSALS) {
      it(refusal.name, async () => {
        const before = await fixture.read(PATH);
        const head = await fixture.head();

        const result = await fixture.ops.writeSource(
          { path: PATH, content: refusal.content, baseHash: await fixture.hash(PATH) },
          PUBLIC,
        );

        expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
        expect(!result.ok && result.error.message).toMatch(refusal.message);
        expect(await fixture.read(PATH)).toBe(before);
        expect(await fixture.head()).toBe(head);
        expect(await fixture.status()).toBe("");
      });
    }

    it("an enum value outside the list", async () => {
      const path = "gatherings/river-city-meetup-2026.md";
      const before = await fixture.read(path);

      const result = await fixture.ops.writeSource(
        {
          path,
          content: before.replace("kind: meetup", "kind: party"),
          baseHash: await fixture.hash(path),
        },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422 });
      expect(!result.ok && result.error.message).toMatch(
        /kind: "party" is not one of meetup, workshop, conference/,
      );
      expect(await fixture.read(path)).toBe(before);
    });

    it("a readonly file", async () => {
      const path = "notes/manifesto.md";

      const result = await fixture.ops.writeSource(
        { path, content: "x\n", baseHash: await fixture.hash(path) },
        PRIVATE,
      );

      expect(result).toMatchObject({ ok: false, status: 403, error: { code: "readonly" } });
      expect(await fixture.status()).toBe("");
    });

    it("a private item without the flag", async () => {
      const path = "journal/diary.md";

      const result = await fixture.ops.writeSource(
        { path, content: "x\n", baseHash: await fixture.hash(path) },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 404, error: { code: "not-found" } });
      expect(await fixture.status()).toBe("");
    });

    it("a file with private lines when they are hidden, so they cannot be dropped", async () => {
      const path = "contacts/lena-okafor.md";
      const before = await fixture.read(path);

      const result = await fixture.ops.writeSource(
        { path, content: "x\n", baseHash: await fixture.hash(path) },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      expect(await fixture.read(path)).toBe(before);
      expect(await fixture.status()).toBe("");
    });

    it("a file with a link that was shown as a placeholder, so it cannot be destroyed", async () => {
      const path = "notes/scratch.md";
      await fixture.seed(path, "# Scratch\n`[[jonas-weber]]`\n");
      const shown = fixture.index.item(path, PUBLIC);
      expect(shown?.body).toBe("# Scratch\n`…`\n");

      const request = {
        path,
        content: `${shown?.body}More.\n`,
        baseHash: await fixture.hash(path),
      };

      expect(await fixture.ops.writeSource(request, PUBLIC)).toMatchObject({
        ok: false,
        status: 422,
        error: { code: "invalid" },
      });
      expect(await fixture.read(path)).toBe("# Scratch\n`[[jonas-weber]]`\n");
      expectOk(await fixture.ops.writeSource(request, PRIVATE));
    });

    it("content above the size cap", async () => {
      const result = await fixture.ops.writeSource(
        { path: PATH, content: "é".repeat(300_000), baseHash: await fixture.hash(PATH) },
        PRIVATE,
      );

      expect(result).toMatchObject({ ok: false, status: 422, error: { code: "invalid" } });
      expect(await fixture.status()).toBe("");
    });

    it("unknown paths, templates and paths outside the vault", async () => {
      for (const path of [
        "notes/nothing.md",
        "tasks/_template.md",
        "../outside.md",
        "/etc/passwd",
        "notes\\a.md",
      ]) {
        const result = await fixture.ops.writeSource(
          { path, content: "x\n", baseHash: "0".repeat(64) },
          PUBLIC,
        );

        expect(result).toMatchObject({ ok: false, status: 404 });
      }

      expect(await fixture.status()).toBe("");
    });

    it("content identical to the file", async () => {
      const head = await fixture.head();

      const result = await fixture.ops.writeSource(
        { path: PATH, content: await fixture.read(PATH), baseHash: await fixture.hash(PATH) },
        PUBLIC,
      );

      expect(result).toMatchObject({ ok: false, status: 422 });
      expect(await fixture.head()).toBe(head);
    });
  });

  it("lets a file that already breaks the frontmatter be edited without making it worse", async () => {
    const path = "notes/broken-frontmatter.md";
    const before = await fixture.read(path);

    expectOk(
      await fixture.ops.writeSource(
        { path, content: `${before}\nMore words.\n`, baseHash: await fixture.hash(path) },
        PRIVATE,
      ),
    );

    expectOk(
      await fixture.ops.writeSource(
        {
          path,
          content: "---\ntitle: Fixed\nstatus: draft\n---\n\nFixed.\n",
          baseHash: await fixture.hash(path),
        },
        PRIVATE,
      ),
    );
  });

  it("edits a file with private lines when private mode is on", async () => {
    const path = "contacts/lena-okafor.md";
    const content = `${await fixture.read(path)}One more line.\n`;

    expectOk(
      await fixture.ops.writeSource({ path, content, baseHash: await fixture.hash(path) }, PRIVATE),
    );

    expect(await fixture.read(path)).toBe(content);
  });
});
