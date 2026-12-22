import { describe, expect, it } from "vite-plus/test";

import {
  parseCourse,
  resourceOf,
  setSteps,
  settled,
  stepKey,
} from "../../src/components/cockpit/widgets/course-model.ts";

const source = `---
title: Gardening
---

# Gardening

How to use this.

## Soil

What plants stand in.

### 1. Compost

- [x] Watch [Compost basics](https://www.youtube.com/watch?v=abc), Ada, 4:20
- [ ] Build a heap
  in the shade
- [ ] Read more, optional

Turn it weekly.

### 2. Mulch

- [ ] Answer: why mulch?

## Glossary

\`\`\`
- [ ] not a step
\`\`\`
`;

const HEAP = source.split("\n").indexOf("- [ ] Build a heap");

describe("courses", () => {
  it("reads modules, lessons and steps, leaving optional steps out of the count", () => {
    const course = parseCourse(source);

    expect(course).toMatchObject({ intro: "How to use this.", done: 1, total: 3 });
    expect(course.modules).toMatchObject([
      {
        title: "Soil",
        intro: "What plants stand in.",
        lessons: [
          {
            title: "1. Compost",
            notes: "Turn it weekly.",
            steps: [
              { done: true, optional: false },
              { line: HEAP, done: false, text: "Build a heap in the shade" },
              { optional: true },
            ],
          },
          { title: "2. Mulch" },
        ],
      },
    ]);
    expect(course.extras.map((extra) => extra.title)).toEqual(["Glossary"]);
  });

  it("ticks one line and leaves a step that moved alone", () => {
    const want = { line: HEAP, raw: stepKey("- [ ] Build a heap"), done: true };
    const ticked = setSteps(source, [want]);

    expect(ticked).toBe(source.replace("- [ ] Build", "- [x] Build"));
    expect(settled(source, want)).toBe(false);
    expect(settled(ticked, want)).toBe(true);
    expect(setSteps(source, [{ ...want, line: HEAP + 2 }])).toBe(source);
  });

  it("turns a step that is a link into something to open", () => {
    expect(resourceOf("Watch [Compost basics](https://youtu.be/abc), Ada, 4:20")).toEqual({
      title: "Compost basics",
      url: "https://youtu.be/abc",
      video: true,
      details: "Ada, 4:20",
    });
    expect(resourceOf("Read [A guide](https://example.com/guide)")).toMatchObject({ video: false });
    expect(resourceOf("Build a heap")).toBeNull();
  });
});
