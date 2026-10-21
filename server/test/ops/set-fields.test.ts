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
