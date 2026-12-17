import { describe, expect, it } from "vite-plus/test";

import {
  delegationInvolvesPerson,
  delegationPersonKey,
  delegationUrgency,
  delegationsForItemPath,
  formatTeamLabel,
  sortDelegations,
  type DelegationItem,
} from "../src/delegations.ts";

function makeItem(overrides: Partial<DelegationItem> = {}): DelegationItem {
  return {
    id: "del-1",
    team: "eventi",
    title: "Coordinamento sala workshop",
    lead: {
      kind: "person",
      raw: "[[marta-quiroga]]",
      target: "marta-quiroga",
      slug: "marta-quiroga",
      label: "Marta Quiroga",
      path: "contacts/marta-quiroga.md",
      resolved: true,
    },
    contributors: [
      {
        kind: "person",
        raw: "[[jonas-weber]]",
        target: "jonas-weber",
        slug: "jonas-weber",
        label: "Jonas Weber",
        path: "contacts/jonas-weber.md",
        resolved: true,
      },
    ],
    status: "planned",
    due: "2026-10-25",
    nextStep: "Confermare disponibilita sala",
    result: null,
    resultLink: null,
    sourcePath: "work/teams/delegations.md",
    line: 5,
    private: false,
    links: [],
    ...overrides,
  };
}

describe("delegations helpers", () => {
  it("computes urgency on open items without ever changing status", () => {
    const overdue = makeItem({ status: "planned", due: "2026-10-15" });
    expect(delegationUrgency(overdue, "2026-10-20")).toEqual({
      urgency: "overdue",
      daysUntilDue: -5,
    });
    expect(overdue.status).toBe("planned");

    expect(
      delegationUrgency(makeItem({ status: "in_progress", due: "2026-10-20" }), "2026-10-20"),
    ).toEqual({
      urgency: "due_today",
      daysUntilDue: 0,
    });

    expect(
      delegationUrgency(makeItem({ status: "waiting", due: "2026-10-26" }), "2026-10-20"),
    ).toEqual({
      urgency: "due_soon",
      daysUntilDue: 6,
    });

    expect(
      delegationUrgency(makeItem({ status: "planned", due: "2026-11-10" }), "2026-10-20"),
    ).toEqual({
      urgency: "upcoming",
      daysUntilDue: 21,
    });

    expect(
      delegationUrgency(makeItem({ status: "done", due: "2026-10-10" }), "2026-10-20"),
    ).toEqual({
      urgency: "none",
      daysUntilDue: null,
    });

    expect(
      delegationUrgency(makeItem({ status: "cancelled", due: "2026-10-10" }), "2026-10-20"),
    ).toEqual({
      urgency: "none",
      daysUntilDue: null,
    });
  });

  it("matches person filter for both lead and contributor, including self and unresolved refs", () => {
    const shared = makeItem();

    const selfOwned = makeItem({
      id: "del-self",
      lead: { kind: "self", raw: "self" },
      contributors: [
        {
          kind: "person",
          raw: "[[ghost-member]]",
          target: "ghost-member",
          slug: "ghost-member",
          label: "Ghost Member",
          path: null,
          resolved: false,
        },
      ],
    });

    expect(delegationInvolvesPerson(shared, "path:contacts/marta-quiroga.md")).toBe(true);
    expect(delegationInvolvesPerson(shared, "path:contacts/jonas-weber.md")).toBe(true);
    expect(delegationInvolvesPerson(shared, "path:contacts/lena-okafor.md")).toBe(false);
    expect(delegationInvolvesPerson(selfOwned, "self")).toBe(true);
    expect(delegationInvolvesPerson(selfOwned, "unresolved:ghost-member")).toBe(true);
    expect(delegationPersonKey(selfOwned.lead)).toBe("self");

    const marta = delegationsForItemPath([shared, selfOwned], "contacts/marta-quiroga.md");
    expect(marta.leading.map((entry) => entry.id)).toEqual(["del-1"]);
    expect(marta.contributing).toEqual([]);

    const jonas = delegationsForItemPath([shared, selfOwned], "contacts/jonas-weber.md");
    expect(jonas.leading).toEqual([]);
    expect(jonas.contributing.map((entry) => entry.id)).toEqual(["del-1"]);
  });

  it("formats arbitrary team slugs dynamically", () => {
    expect(formatTeamLabel("eventi")).toBe("Eventi");
    expect(formatTeamLabel("it")).toBe("IT");
    expect(formatTeamLabel("design")).toBe("Design");
    expect(formatTeamLabel("social")).toBe("Social");
    expect(formatTeamLabel("media-ops")).toBe("Media Ops");
  });

  it("sorts overdue and soon open items ahead of upcoming and historical ones", () => {
    const items = [
      makeItem({ id: "done-1", status: "done", due: "2026-10-01" }),
      makeItem({ id: "later", status: "planned", due: "2026-11-30" }),
      makeItem({ id: "overdue", status: "planned", due: "2026-10-15" }),
      makeItem({ id: "soon", status: "in_progress", due: "2026-10-22" }),
      makeItem({ id: "no-due", status: "waiting", due: null }),
    ];

    expect(sortDelegations(items, "2026-10-20").map((entry) => entry.id)).toEqual([
      "overdue",
      "soon",
      "later",
      "no-due",
      "done-1",
    ]);
  });
});
