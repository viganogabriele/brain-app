import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { VaultIndex } from "../../src/index/vault-index.ts";

it("indexes 500 files in under 1.5 seconds", async () => {
  const root = await mkdtemp(join(tmpdir(), "brain-scale-"));
  let index: VaultIndex | undefined;

  try {
    await mkdir(join(root, "records"));
    await Promise.all(
      Array.from({ length: 500 }, (_, number) =>
        writeFile(
          join(root, `records/entry-${number}.md`),
          `---\ntitle: Entry ${number}\ndate: 2026-10-20\ntags: [sample]\n---\nBody text with [[entry-${(number + 1) % 500}]].\n`,
        ),
      ),
    );
    const start = performance.now();
    index = await VaultIndex.open(root, { timezone: "UTC" });
    expect(performance.now() - start).toBeLessThan(1500);
    expect(index.graph({ includePrivate: false }).nodes).toHaveLength(500);
    expect(index.graph({ includePrivate: false }).edges).toHaveLength(500);
  } finally {
    index?.close();
    await rm(root, { recursive: true, force: true });
  }
});
