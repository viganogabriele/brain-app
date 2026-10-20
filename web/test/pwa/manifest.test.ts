import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vite-plus/test";
import { z } from "zod";

const PUBLIC = join(import.meta.dirname, "..", "..", "public");

const ManifestSchema = z.object({
  name: z.literal("brain"),
  start_url: z.literal("/chat"),
  display: z.literal("standalone"),
  theme_color: z.literal("#060708"),
  background_color: z.literal("#060708"),
  icons: z.array(z.object({ src: z.string(), sizes: z.string(), type: z.string() })).min(2),
});

it("parses and has the keys an installable app needs", () => {
  const manifest = ManifestSchema.parse(
    JSON.parse(readFileSync(join(PUBLIC, "manifest.webmanifest"), "utf8")),
  );

  expect(manifest.icons.map((icon) => icon.sizes)).toEqual(
    expect.arrayContaining(["192x192", "512x512"]),
  );
});

it("points every icon at a file that exists", () => {
  const manifest = ManifestSchema.parse(
    JSON.parse(readFileSync(join(PUBLIC, "manifest.webmanifest"), "utf8")),
  );

  for (const icon of [...manifest.icons.map((entry) => entry.src), "/icons/apple-touch-icon.png"])
    expect(readFileSync(join(PUBLIC, icon)).length).toBeGreaterThan(0);
});

it("writes real PNGs of the declared sizes", () => {
  for (const [file, size] of [
    ["icon-192.png", 192],
    ["icon-512.png", 512],
    ["apple-touch-icon.png", 180],
  ] as const) {
    const bytes = readFileSync(join(PUBLIC, "icons", file));

    expect(bytes.subarray(1, 4).toString("ascii")).toBe("PNG");
    expect(bytes.readUInt32BE(16)).toBe(size);
    expect(bytes.readUInt32BE(20)).toBe(size);
  }
});

it("links the manifest and the icons from index.html", () => {
  const html = readFileSync(join(PUBLIC, "..", "index.html"), "utf8");

  expect(html).toContain('rel="manifest" href="/manifest.webmanifest"');
  expect(html).toContain('rel="apple-touch-icon" href="/icons/apple-touch-icon.png"');
});
