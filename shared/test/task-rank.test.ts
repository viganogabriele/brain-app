import { describe, expect, it } from "vite-plus/test";

import type { AppTask } from "../src/tasks.ts";
import { endOfWeek, nextUpTasks, rankTasks, scoreTask, taskBucket } from "../src/task-rank.ts";

// Tuesday.
const today = "2026-12-01";

function task(id: string, patch: Partial<AppTask> = {}): AppTask {
  return {
    id,
    title: id,
    notes: "",
    due: null,
    priority: "normal",
    listId: null,
    done: false,
    version: 1,
    createdAt: "2026-11-30T09:00:00Z",
    updatedAt: "2026-11-30T09:00:00Z",
    sourcePath: null,
    ...patch,
  };
}

describe("taskBucket", () => {
  it.each([
    ["2026-11-28", "overdue"],
    ["2026-12-01", "today"],
    ["2026-12-02", "tomorrow"],
    ["2026-12-06", "week"],
    ["2026-12-07", "later"],
  ] as const)("puts %s in %s", (due, bucket) => {
    expect(taskBucket(task("a", { due }), today)).toBe(bucket);
  });

  it("separates undated and completed tasks", () => {
    expect(taskBucket(task("a"), today)).toBe("none");
    expect(taskBucket(task("a", { done: true, due: "2026-11-01" }), today)).toBe("done");
  });

  it("closes the week on Sunday", () => {
    expect(endOfWeek("2026-12-01")).toBe("2026-12-06");
    expect(endOfWeek("2026-12-06")).toBe("2026-12-06");
    expect(endOfWeek("2026-12-07")).toBe("2026-12-13");
  });
});

describe("scoreTask", () => {
  it.each([
    [{ due: "2026-11-28" }, "Overdue 3 days", "overdue"],
    [{ due: "2026-11-30" }, "Overdue since yesterday", "overdue"],
    [{ due: "2026-11-10" }, "Overdue 3 weeks", "overdue"],
    [{ due: "2026-12-01", priority: "high" }, "Due today · high priority", "today"],
    [{ due: "2026-12-02" }, "Due tomorrow", "soon"],
    [{ due: "2026-12-04" }, "Due Friday", "soon"],
    [{ priority: "high" }, "High priority", "priority"],
    [{ createdAt: "2026-11-10T08:00:00Z" }, "Waiting for 3 weeks", "stale"],
    [{ createdAt: "2026-08-01T08:00:00Z" }, "Waiting for 4 months", "stale"],
    [{ due: "2026-12-20" }, "Due in 2 weeks", "normal"],
    [{}, "Next in line", "normal"],
  ] as const)("explains %o", (patch, reason, urgency) => {
    expect(scoreTask(task("a", patch), today)).toMatchObject({ reason, urgency });
  });

  it("ranks overdue over today over soon over undated", () => {
    const scores = [
      { due: "2026-11-25" },
      { due: "2026-12-01" },
      { due: "2026-12-02" },
      { due: "2026-12-05" },
      {},
    ].map((patch) => scoreTask(task("a", patch), today).score);

    expect(scores).toEqual(scores.toSorted((a, b) => b - a));
  });

  it("lifts high priority and sinks low priority", () => {
    const normal = scoreTask(task("a", { due: "2026-12-03" }), today).score;

    expect(
      scoreTask(task("a", { due: "2026-12-03", priority: "high" }), today).score,
    ).toBeGreaterThan(normal);
    expect(scoreTask(task("a", { due: "2026-12-03", priority: "low" }), today).score).toBeLessThan(
      normal,
    );
  });
});

describe("rankTasks", () => {
  it("orders open tasks by urgency and completed ones by recency, last", () => {
    const ranked = rankTasks(
      [
        task("undated"),
        task("done-old", { done: true, updatedAt: "2026-11-01T00:00:00Z" }),
        task("today", { due: "2026-12-01" }),
        task("overdue", { due: "2026-11-29" }),
        task("done-new", { done: true, updatedAt: "2026-11-30T00:00:00Z" }),
        task("high", { priority: "high" }),
      ],
      today,
    );

    expect(ranked.map((entry) => entry.id)).toEqual([
      "overdue",
      "today",
      "high",
      "undated",
      "done-new",
      "done-old",
    ]);
  });

  it("breaks ties by due date, then age", () => {
    const ranked = rankTasks(
      [
        task("newer", { createdAt: "2026-11-30T10:00:00Z" }),
        task("older", { createdAt: "2026-11-29T10:00:00Z" }),
      ],
      today,
    );

    expect(ranked.map((entry) => entry.id)).toEqual(["older", "newer"]);
  });
});

describe("nextUpTasks", () => {
  it("suggests up to two tasks with a reason", () => {
    const next = nextUpTasks(
      [
        task("later", { due: "2026-12-30" }),
        task("overdue", { due: "2026-11-28" }),
        task("today", { due: "2026-12-01", priority: "high" }),
        task("tomorrow", { due: "2026-12-02" }),
      ],
      today,
    );

    expect(next.map((entry) => [entry.task.id, entry.reason])).toEqual([
      ["overdue", "Overdue 3 days"],
      ["today", "Due today · high priority"],
    ]);
  });

  it("falls back to the first task when nothing is pressing", () => {
    expect(
      nextUpTasks([task("b"), task("a", { createdAt: "2026-11-25T00:00:00Z" })], today).map(
        (entry) => entry.task.id,
      ),
    ).toEqual(["a"]);
  });

  it("skips completed tasks and handles an empty list", () => {
    expect(nextUpTasks([task("a", { done: true })], today)).toEqual([]);
  });
});
