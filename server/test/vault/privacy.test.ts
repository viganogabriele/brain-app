import { describe, expect, it } from "vite-plus/test";

import { hasPrivateLines, stripPrivateLines } from "../../src/vault/privacy.ts";

describe("private lines", () => {
  it("detects the marker anywhere in a line, in any case", () => {
    expect(hasPrivateLines("public\nsecret [private]\n")).toBe(true);
    expect(hasPrivateLines("[PRIVATE] secret")).toBe(true);
    expect(hasPrivateLines("inside [PrIvAtE] text")).toBe(true);
    expect(hasPrivateLines("private [privacy] [ private ]")).toBe(false);
    expect(hasPrivateLines("")).toBe(false);
  });

  it("removes entire marked lines and preserves CRLF and a missing final newline", () => {
    const text = "keep 🍞\r\nhide [private]\r\n\r\n[PRIVATE] hide too\r\nlast";

    expect(stripPrivateLines(text)).toBe("keep 🍞\r\n\r\nlast");
    expect(stripPrivateLines("first\nlast [private]")).toBe("first\n");
    expect(stripPrivateLines("[private]\n[PRIVATE]")).toBe("");
  });

  it("leaves public text and mixed line endings exactly intact", () => {
    const text = "first\r\nsecond\n\r\nlast 東京";

    expect(stripPrivateLines(text)).toBe(text);
    expect(stripPrivateLines("")).toBe("");
    expect(stripPrivateLines("[private]\r\nkeep\n[PRIVATE]\nlast\r\n")).toBe("keep\nlast\r\n");
  });
});
