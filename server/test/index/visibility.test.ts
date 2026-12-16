import { expect, it } from "vite-plus/test";
import { publicFile, publicRedactor } from "../../src/index/visibility.ts";
import { visibleSyncStatus } from "../../src/sync/status.ts";
import type { VaultFile } from "../../src/vault/types.ts";

function makeFile(overrides: Partial<VaultFile> & { path: string; slug: string }): VaultFile {
  const content = overrides.content ?? "# Note\n";

  return {
    path: overrides.path,
    slug: overrides.slug,
    content,
    body: overrides.body ?? content,
    hash: "hash",
    mtimeMs: 0,
    isPrivate: overrides.isPrivate ?? false,
    isReadonly: false,
    isTemplate: false,
    frontmatter: overrides.frontmatter ?? {
      present: false,
      ok: true,
      closeStart: 0,
      eol: "\n",
      fields: {},
      entries: [],
      error: null,
      block: { start: 0, end: 0 },
    },
    links: overrides.links ?? [],
  };
}

it("redacts wikilinks to private and deleted-private targets while preserving aliases", () => {
  const files = [
    makeFile({ path: "notes/public.md", slug: "public" }),
    makeFile({ path: "notes/secret.md", slug: "secret", isPrivate: true }),
  ];

  const redact = publicRedactor(files, ["private/gone.md"]);

  expect(redact("See [[public]], [[secret]], [[secret|friend]], and [[gone]].")).toBe(
    "See [[public]], …, friend, and ….",
  );
});

it("strips private lines from body and hides frontmatter fields containing private lines", () => {
  const secret = makeFile({ path: "notes/secret.md", slug: "secret", isPrivate: true });

  const content =
    "---\nnote: keep\nsecret_note: hidden [private]\n---\nPublic line\nSecret [private]\nSee [[secret]]\n";

  const file = makeFile({
    path: "notes/pub.md",
    slug: "pub",
    content,
    body: "Public line\nSecret [private]\nSee [[secret]]\n",
    frontmatter: {
      present: true,
      ok: true,
      closeStart: 46,
      eol: "\n",
      fields: { note: "keep", secret_note: "hidden [private]" },
      entries: [
        { key: "note", range: { start: 4, end: 14 }, lines: { start: 1, end: 1 } },
        { key: "secret_note", range: { start: 15, end: 45 }, lines: { start: 2, end: 2 } },
      ],
      error: null,
      block: { start: 0, end: 50 },
    },
  });

  const redacted = publicFile(file, publicRedactor([file, secret]));
  expect(redacted.frontmatter.fields).toEqual({ note: "keep" });
  expect(redacted.body).not.toContain("Secret");
  expect(redacted.body).not.toContain("[[secret]]");
  expect(redacted.body).toContain("Public line");
});

it("filters private conflict files and redacts git messages in non-private sync status", () => {
  const status = {
    state: "conflict" as const,
    remote: true,
    lastPullAt: null,
    lastPushAt: null,
    ahead: 1,
    conflictFiles: ["notes/public.md", "private/secret.md"],
    message: "CONFLICT (content): Merge conflict in private/secret.md",
  };

  const filtered = visibleSyncStatus(status, (path) => path.startsWith("private/"), false);
  expect(filtered.conflictFiles).toEqual(["notes/public.md"]);
  expect(filtered.message).toBe("Sync conflict");

  const full = visibleSyncStatus(status, (path) => path.startsWith("private/"), true);
  expect(full).toEqual(status);
});
