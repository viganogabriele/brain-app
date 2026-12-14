import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { VaultIndex } from "../../src/index/vault-index.ts";

it("keeps contact schedules, aliases and organisation links scoped to visible files", async () => {
  const root = await mkdtemp(join(tmpdir(), "network-"));
  const map = "work/student-orgs-map.md";
  const person = "members/ada.md";
  const hidden = { includePrivate: false };
  const visible = { includePrivate: true };

  const schema = {
    private: [map, "work/orgs/**", "members/hidden.md"],
    collections: {
      members: {
        title: "name",
        fields: {
          closeness: { type: "enum", values: ["never-met", "know", "friendly", "close"] },
          nickname: { type: "text", alias: true },
          seen: {
            type: "date",
            agenda: false,
            stale_after_days: { by: "closeness", close: 30, friendly: 45, know: 90 },
          },
        },
        views: [
          {
            type: "board",
            group_by: "closeness",
            label: "Network",
            filter: [{ field: "closeness", op: "not", values: ["never-met"] }],
          },
        ],
      },
      orgs: {
        folder: "work/orgs",
        fields: { seen: { type: "date", stale_after_days: 60 } },
      },
    },
  };

  const files = {
    ".brain/schema.json": JSON.stringify(schema),
    "members/_template.md":
      "---\nname:\naliases: []\ncloseness:\nwant_to_meet: false\nemail:\n---\n",
    [person]:
      "---\nname: Ada\naliases: [Ace, Twin, Bea]\nnickname: Sparkle\ncloseness: close\nseen: 2026-11-13\n---\n",
    "members/other.md":
      "---\nname: Bea\naliases: [Twin]\ncloseness: friendly\nseen: 2026-01-01\n---\nAce",
    "members/new.md": "---\nname: Jo\ncloseness: never-met\nseen: 2020-01-01\n---\n",
    "members/hidden.md": "---\nname: Secret\naliases: [SecretNick]\n---\n",
    "note.md": "[[Sparkle]] [[Twin]] [[SecretNick]] [[Bea]]",
    "bea.md": "# Direct slug",
    "work/orgs/team.md": '---\ncontacts: ["[[ada]]"]\nseen: 2026-10-01\n---\n',
    [map]: "# PrivateDirectory\n\n| Contact |\n|---|\n" + "| [[ada]] |\n".repeat(60),
  };

  let index: VaultIndex | undefined;

  try {
    for (const folder of [".brain", "members", "work/orgs"])
      await mkdir(join(root, folder), { recursive: true });

    for (const [path, text] of Object.entries(files)) await writeFile(join(root, path), text);
    index = await VaultIndex.open(root, {
      timezone: "UTC",
      now: () => new Date("2026-12-14T12:00:00Z"),
    });
    const members = index.collections(hidden).find((c) => c.name === "members");
    expect(members?.views[0]).toMatchObject({
      label: "Network",
      groupBy: "closeness",
      filter: schema.collections.members.views[0]?.filter,
    });
    expect(members?.templateFields).toMatchObject({
      closeness: null,
      want_to_meet: false,
      aliases: [],
    });
    expect(index.today(visible).keepInTouch.map((entry) => entry.item.title)).toEqual([
      "Ada",
      "Bea",
    ]);
    expect(index.today(visible).stale.map((entry) => entry.item.path)).toContain(
      "work/orgs/team.md",
    );
    expect(index.today(visible).stale.map((entry) => entry.item.path)).not.toContain(
      "members/new.md",
    );
    expect(index.search("Ace", 5, hidden)[0]).toMatchObject({
      path: person,
      snippet: "Alias: Ace",
    });
    expect(index.item("note.md", hidden)?.links[0]?.resolved).toBe(person);
    expect(index.item("note.md", hidden)?.links[1]?.resolved).toBeNull();
    expect(index.item("note.md", hidden)?.links[3]?.resolved).toBe("bea.md");
    expect(index.item("note.md", hidden)?.body).not.toContain("SecretNick");
    expect(index.problems(hidden).filter((p) => p.kind === "duplicate-alias")).toHaveLength(2);
    expect(index.item(map, hidden)).toBeNull();
    expect(index.item(map, visible)?.links).toHaveLength(60);
    expect(index.search("PrivateDirectory", 5, hidden)).toEqual([]);
    expect(index.search("PrivateDirectory", 5, visible)[0]?.path).toBe(map);
    expect(JSON.stringify(index.graph(hidden))).not.toContain(map);
    expect(index.graph(visible).edges.some((e) => e.source === map || e.target === map)).toBe(true);
    expect(index.item(person, hidden)?.linked.map((link) => link.item.path)).toEqual(["note.md"]);
    expect(index.item(person, visible)?.linked).toContainEqual(
      expect.objectContaining({ incomingFields: ["contacts"] }),
    );
  } finally {
    index?.close();
    await rm(root, { recursive: true, force: true });
  }
});
