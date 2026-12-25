import type { AgendaEntry } from "@brain/shared";
import { describe, expect, it } from "vite-plus/test";

import { agendaGroups } from "../../src/components/cockpit/widgets/agenda-model.ts";

const today = "2026-10-12";

function entry(day: string, collection: string, done = false): AgendaEntry {
  return {
    item: {
      path: `${collection}/${day}.md`,
      slug: day,
      collection,
      title: day,
      fields: {},
      private: false,
      excerpt: "",
      readonly: false,
      hash: "",
      linkCount: 0,
    },
    field: "date",
    day,
    overdue: day < today,
    done,
  };
}

const days = (entries: AgendaEntry[]) => entries.map((item) => item.day);
const all = { today, limit: 4, only: [], overdue: [] };

describe("agendaGroups", () => {
  it("shows only the days ahead unless a collection keeps its late dates", () => {
    const entries = [entry("2026-10-01", "ideas"), entry("2026-10-12", "events")];

    expect(agendaGroups(entries, all).late).toEqual([]);
    expect(days(agendaGroups(entries, { ...all, overdue: ["ideas"] }).late)).toEqual([
      "2026-10-01",
    ]);
  });

  it("leaves past events alone and drops what is done", () => {
    const entries = [entry("2026-10-01", "events"), entry("2026-10-02", "ideas", true)];

    expect(agendaGroups(entries, { ...all, overdue: ["ideas"] }).late).toEqual([]);
  });

  it("never lets late dates crowd out what is ahead, and counts the ones left out", () => {
    const entries = [
      ...["01", "02", "03", "04", "05"].map((day) => entry(`2026-10-${day}`, "ideas")),
      ...["13", "14", "15"].map((day) => entry(`2026-10-${day}`, "events")),
    ];

    const groups = agendaGroups(entries, { ...all, overdue: ["ideas"] });

    expect(days(groups.late)).toEqual(["2026-10-04", "2026-10-05"]);
    expect(groups.moreLate).toBe(3);
    expect(groups.days.map(([day]) => day)).toEqual(["2026-10-13", "2026-10-14"]);
  });

  it("gives late dates the lines nothing ahead needs", () => {
    const entries = ["01", "02", "03", "04", "05"].map((day) => entry(`2026-10-${day}`, "ideas"));

    expect(agendaGroups(entries, { ...all, overdue: ["ideas"] }).late).toHaveLength(4);
  });
});
