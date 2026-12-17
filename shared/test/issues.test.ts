import { describe, expect, it } from "vite-plus/test";

import {
  defaultIssueStatus,
  isIssuePath,
  issuePriorityToTaskPriority,
  issueStage,
  IssueCreateInputSchema,
  IssueUpdateInputSchema,
} from "../src/issues.ts";

describe("issue helpers", () => {
  it("distinguishes evaluating from actionable and done statuses", () => {
    expect(issueStage("evaluating")).toBe("evaluating");
    expect(issueStage("todo")).toBe("actionable");
    expect(issueStage("in-progress")).toBe("actionable");
    expect(issueStage("done")).toBe("done");
  });

  it("picks evaluating by default for idea and proposal, todo for actionable work", () => {
    expect(defaultIssueStatus("idea")).toBe("evaluating");
    expect(defaultIssueStatus("proposal")).toBe("evaluating");
    expect(defaultIssueStatus("improvement")).toBe("todo");
    expect(defaultIssueStatus("feature")).toBe("todo");
    expect(defaultIssueStatus("bug")).toBe("todo");
  });

  it("maps issue priority to task priority", () => {
    expect(issuePriorityToTaskPriority("urgent")).toBe("high");
    expect(issuePriorityToTaskPriority("high")).toBe("high");
    expect(issuePriorityToTaskPriority("normal")).toBe("normal");
    expect(issuePriorityToTaskPriority("low")).toBe("low");
  });

  it("accepts only safe markdown paths inside .brain/issues", () => {
    expect(isIssuePath(".brain/issues/alpha/add-cache.md")).toBe(true);
    expect(isIssuePath(".brain/issues/standalone.md")).toBe(true);
    expect(isIssuePath(".brain/issues/alpha/sub/too-deep.md")).toBe(false);
    expect(isIssuePath(".brain/issues/../theme.md")).toBe(false);
    expect(isIssuePath(".brain/issues/.hidden.md")).toBe(false);
    expect(isIssuePath(".brain/issues/alpha/note.txt")).toBe(false);
    expect(isIssuePath("notes/regular.md")).toBe(false);
  });

  it("validates create and update payloads with sensible defaults", () => {
    const created = IssueCreateInputSchema.parse({
      projectPath: "work/alpha.md",
      title: "  Improve offline sync  ",
    });

    expect(created).toEqual({
      projectPath: "work/alpha.md",
      title: "Improve offline sync",
      description: "",
      type: "idea",
      priority: "normal",
    });

    const patch = IssueUpdateInputSchema.parse({
      baseHash: "abc123",
      status: "todo",
    });

    expect(patch).toEqual({ baseHash: "abc123", status: "todo" });
  });
});
