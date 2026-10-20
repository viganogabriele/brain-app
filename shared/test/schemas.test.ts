import { describe, expect, it } from "vite-plus/test";

import { ServerEventSchema, SetFieldRequestSchema } from "../src/index.ts";

describe("API schemas", () => {
  it("validate a set-field request", () => {
    const ok = SetFieldRequestSchema.safeParse({
      path: "a.md",
      key: "due",
      value: null,
      baseHash: "x",
    });

    const badKey = SetFieldRequestSchema.safeParse({
      path: "a.md",
      key: "a b",
      value: 1,
      baseHash: "x",
    });

    expect(ok.success).toBe(true);
    expect(badKey.success).toBe(false);
  });

  it("parse server events", () => {
    const event = ServerEventSchema.parse({ type: "index", version: 3, changed: ["a.md"] });

    expect(event.type).toBe("index");
  });
});
