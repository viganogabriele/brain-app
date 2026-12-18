import { describe, expect, it } from "vite-plus/test";

import {
  buildPersonWorkloads,
  delegationInvolvesPerson,
  delegationPersonKey,
  delegationUrgency,
  delegationsForItemPath,
  formatTeamLabel,
  isSelfAssignedDelegation,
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
    assignedBy: null,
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

  it("distinguishes assignedBy from lead/contributors and detects autonomous self-assignment", () => {
    const priya = {
      kind: "person" as const,
      raw: "[[priya-natarajan]]",
      target: "priya-natarajan",
      slug: "priya-natarajan",
      label: "Priya Natarajan",
      path: "contacts/priya-natarajan.md",
      resolved: true,
    };

    const marta = makeItem().lead;

    const assignedByOther = makeItem({
      id: "des-assign",
      team: "design",
      assignedBy: priya,
    });

    const autonomousPerson = makeItem({
      id: "it-auto",
      team: "it",
      lead: marta,
      contributors: [],
      assignedBy: marta,
    });

    const autonomousSelf = makeItem({
      id: "it-self",
      team: "it",
      lead: { kind: "self", raw: "self" },
      contributors: [],
      assignedBy: { kind: "self", raw: "self" },
    });

    const legacyUnknown = makeItem({
      id: "legacy-1",
      assignedBy: null,
    });

    expect(isSelfAssignedDelegation(assignedByOther)).toBe(false);
    expect(isSelfAssignedDelegation(autonomousPerson)).toBe(true);
    expect(isSelfAssignedDelegation(autonomousSelf)).toBe(true);
    expect(isSelfAssignedDelegation(legacyUnknown)).toBe(false);

    // Assigner is NOT counted as lead or contributor.
    expect(delegationInvolvesPerson(assignedByOther, "path:contacts/priya-natarajan.md")).toBe(
      false,
    );

    const priyaGroups = delegationsForItemPath(
      [assignedByOther, autonomousPerson, legacyUnknown],
      "contacts/priya-natarajan.md",
    );

    expect(priyaGroups.leading).toEqual([]);
    expect(priyaGroups.contributing).toEqual([]);
    expect(priyaGroups.assigned.map((entry) => entry.id)).toEqual(["des-assign"]);

    // Self-taken item stays in leading, not duplicated in assigned-to-others.
    const martaGroups = delegationsForItemPath([autonomousPerson], "contacts/marta-quiroga.md");
    expect(martaGroups.leading.map((entry) => entry.id)).toEqual(["it-auto"]);
    expect(martaGroups.assigned).toEqual([]);
  });

  it("builds alphabetical cross-team person workloads separating lead/contributor, status, deadlines, and zero-open members", () => {
    const priya = {
      kind: "person" as const,
      raw: "[[priya-natarajan]]",
      target: "priya-natarajan",
      slug: "priya-natarajan",
      label: "Priya Natarajan",
      path: "contacts/priya-natarajan.md",
      resolved: true,
    };

    const tomas = {
      kind: "person" as const,
      raw: "[[tomas-ekberg]]",
      target: "tomas-ekberg",
      slug: "tomas-ekberg",
      label: "Tomas Ekberg",
      path: "contacts/tomas-ekberg.md",
      resolved: true,
    };

    const marta = makeItem().lead;

    const jonas = {
      kind: "person" as const,
      raw: "[[jonas-weber]]",
      target: "jonas-weber",
      slug: "jonas-weber",
      label: "Jonas Weber",
      path: "contacts/jonas-weber.md",
      resolved: true,
    };

    const items: DelegationItem[] = [
      // Marta: leads Eventi (planned, overdue) + contributes IT (in_progress, soon) -> engaged on 2 teams.
      makeItem({
        id: "ev-1",
        team: "eventi",
        title: "Prenotazione sala",
        lead: marta,
        contributors: [tomas],
        status: "planned",
        due: "2026-10-18",
      }),
      makeItem({
        id: "it-1",
        team: "it",
        title: "Deploy portale",
        lead: tomas,
        contributors: [marta],
        assignedBy: tomas,
        status: "in_progress",
        due: "2026-10-22",
      }),
      // Tomas also leads Design assigned by Priya (in_progress, later due) -> Tomas has 3 open items, Jonas has 0.
      makeItem({
        id: "des-1",
        team: "design",
        title: "Kit grafico",
        lead: tomas,
        contributors: [],
        assignedBy: priya,
        status: "in_progress",
        due: "2026-11-05",
      }),
      // Jonas only has a completed assignment -> 0 open items registered.
      makeItem({
        id: "soc-done",
        team: "social",
        title: "Recap estate",
        lead: jonas,
        contributors: [],
        status: "done",
        due: "2026-09-20",
      }),
    ];

    const workloads = buildPersonWorkloads(items, "2026-10-20");

    // Strictly alphabetical (Jonas, Marta, Priya, Tomas) — NOT ranked by workload count!
    expect(
      workloads.map((entry) => (entry.person.kind === "person" ? entry.person.label : "")),
    ).toEqual(["Jonas Weber", "Marta Quiroga", "Priya Natarajan", "Tomas Ekberg"]);

    const martaLoad = workloads.find((entry) => entry.key === "path:contacts/marta-quiroga.md");
    expect(martaLoad).toMatchObject({
      teams: ["eventi", "it"],
      plannedCount: 1,
      inProgressCount: 1,
      waitingCount: 0,
      overdueCount: 1,
      soonCount: 1,
    });
    expect(martaLoad?.leadingOpen.map((entry) => entry.id)).toEqual(["ev-1"]);
    expect(martaLoad?.contributingOpen.map((entry) => entry.id)).toEqual(["it-1"]);
    expect(martaLoad?.upcomingDeadlines.map((entry) => entry.id)).toEqual(["ev-1", "it-1"]);

    // Priya only assigned des-1 to Tomas -> 0 open execution items registered.
    const priyaLoad = workloads.find((entry) => entry.key === "path:contacts/priya-natarajan.md");
    expect(priyaLoad?.openItems).toEqual([]);

    // Jonas only has a closed item -> 0 open items registered.
    const jonasLoad = workloads.find((entry) => entry.key === "path:contacts/jonas-weber.md");
    expect(jonasLoad?.openItems).toEqual([]);

    // Filtering members by team "it" keeps Marta & Tomas and STILL reports their full cross-team open load.
    const itPeople = buildPersonWorkloads(items, "2026-10-20", { team: "it" });
    expect(
      itPeople.map((entry) => (entry.person.kind === "person" ? entry.person.label : "")),
    ).toEqual(["Marta Quiroga", "Tomas Ekberg"]);
    expect(itPeople[0]?.teams).toEqual(["eventi", "it"]);
    expect(itPeople[1]?.teams).toEqual(["design", "eventi", "it"]);
  });
});
