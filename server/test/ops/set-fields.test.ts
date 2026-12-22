import { expect, it } from "vite-plus/test";
import { expectOk, openFixture, PUBLIC } from "./helpers.ts";

it("saves a complete profile as one commit and rejects a stale or invalid batch without partial writes", async () => {
  const fixture = await openFixture();

  try {
    const path = "contacts/marta-quiroga.md";
    const original = await fixture.read(path);
    const baseHash = await fixture.hash(path);
    const count = await fixture.commitCount();

    const result = expectOk(
      await fixture.ops.setFields(
        { path, baseHash, fields: { role: "Design lead", company: "Example Studio" } },
        PUBLIC,
      ),
    );

    expect(result.path).toBe(path);
    expect(await fixture.commitCount()).toBe(count + 1);
    const saved = await fixture.read(path);
    expect(saved).toContain("role: Design lead");
    expect(saved).toContain("company: Example Studio");
    expect(saved.split("---").slice(2).join("---")).toBe(
      original.split("---").slice(2).join("---"),
    );
    expect(
      await fixture.ops.setFields({ path, baseHash, fields: { role: "Stale" } }, PUBLIC),
    ).toMatchObject({ ok: false, status: 409 });
    expect(await fixture.read(path)).toBe(saved);
    const fresh = await fixture.hash(path);
    expect(
      await fixture.ops.setFields(
        { path, baseHash: fresh, fields: { role: "Must not land", last_seen: "invalid date" } },
        PUBLIC,
      ),
    ).toMatchObject({ ok: false, status: 422 });
    expect(await fixture.read(path)).toBe(saved);
    expect(await fixture.commitCount()).toBe(count + 1);
  } finally {
    await fixture.cleanup();
  }
});

it("puts a hidden link back where an edit made without private items holds its placeholder", async () => {
  const fixture = await openFixture();

  try {
    const path = "contacts/hidden-links.md";
    await fixture.seed("notes/secret-plan.md", "---\nprivate: true\n---\nSecret.\n");
    await fixture.seed(
      path,
      '---\nname: Hidden Links\nrelated:\n  - "[[secret-plan]]"\n  - "[[marta-quiroga]]"\nsource: "[[secret-plan]]"\n---\n',
    );
    expect(fixture.index.item(path, PUBLIC)?.fields.related).toEqual(["…", "[[marta-quiroga]]"]);

    const change = async (fields: Record<string, string | string[]>) =>
      fixture.ops.setFields({ path, baseHash: await fixture.hash(path), fields }, PUBLIC);

    expectOk(await change({ related: ["…", "[[marta-quiroga]]", "[[lena-okafor]]"] }));
    expect(await fixture.read(path)).toContain(
      '- "[[secret-plan]]"\n  - "[[marta-quiroga]]"\n  - "[[lena-okafor]]"',
    );

    const before = await fixture.read(path);
    // Taking the placeholder out would remove a link the reader was never shown.
    expect(await change({ related: ["[[marta-quiroga]]"] })).toMatchObject({
      ok: false,
      status: 422,
    });
    expect(await change({ source: "Somewhere" })).toMatchObject({ ok: false, status: 422 });
    expect(await fixture.read(path)).toBe(before);
    expect(before).not.toContain("…");
  } finally {
    await fixture.cleanup();
  }
});
