import { describe, expect, it } from "vite-plus/test";

import { parseTaskInput, taskTokenKey } from "../src/task-parse.ts";

// Tuesday.
const today = "2026-12-01";

const lists = [
  { id: "work", name: "Work" },
  { id: "deep", name: "Deep Work" },
  { id: "casa", name: "Casa" },
];

const due = (text: string, base = today) => parseTaskInput(text, { today: base, lists }).due;

describe("parseTaskInput", () => {
  it("reads the full example", () => {
    const parsed = parseTaskInput("Call Mouadh tomorrow 3pm !high #work", { today, lists });

    expect(parsed).toMatchObject({
      title: "Call Mouadh 3pm",
      due: "2026-12-02",
      priority: "high",
      listId: "work",
    });
    expect(parsed.tokens.map((token) => [token.kind, token.text])).toEqual([
      ["due", "tomorrow"],
      ["priority", "!high"],
      ["list", "#work"],
    ]);
  });

  it("leaves plain text alone", () => {
    expect(parseTaskInput("Buy milk", { today })).toEqual({
      title: "Buy milk",
      due: null,
      priority: null,
      listId: null,
      tokens: [],
    });
  });

  it.each([
    ["today", "2026-12-01"],
    ["tonight", "2026-12-01"],
    ["oggi", "2026-12-01"],
    ["stasera", "2026-12-01"],
    ["tomorrow", "2026-12-02"],
    ["Tomorrow", "2026-12-02"],
    ["domani", "2026-12-02"],
    ["dopodomani", "2026-12-03"],
    ["the day after tomorrow", "2026-12-03"],
    ["day after tomorrow", "2026-12-03"],
  ])("understands %s", (phrase, expected) => {
    expect(due(`Pay rent ${phrase}`)).toBe(expected);
  });

  it.each([
    ["monday", "2026-12-07"],
    ["lunedì", "2026-12-07"],
    ["lunedi", "2026-12-07"],
    ["friday", "2026-12-04"],
    ["venerdì", "2026-12-04"],
    ["on friday", "2026-12-04"],
    ["this friday", "2026-12-04"],
    ["sunday", "2026-12-06"],
    ["domenica", "2026-12-06"],
    // The same weekday as today is next week's.
    ["tuesday", "2026-12-08"],
    ["martedì", "2026-12-08"],
    ["next monday", "2026-12-07"],
    ["lunedì prossimo", "2026-12-07"],
    ["next friday", "2026-12-11"],
    ["venerdì prossimo", "2026-12-11"],
    ["prossimo venerdì", "2026-12-11"],
    ["domenica prossima", "2026-12-13"],
  ])("resolves the weekday %s", (phrase, expected) => {
    expect(due(`Gym ${phrase}`)).toBe(expected);
  });

  it.each([
    ["in 3 days", "2026-12-04"],
    ["in 1 day", "2026-12-02"],
    ["in 3d", "2026-12-04"],
    ["in a week", "2026-12-08"],
    ["in two weeks", "2026-12-15"],
    ["in 2w", "2026-12-15"],
    ["in 2 months", "2027-02-01"],
    ["tra 3 giorni", "2026-12-04"],
    ["fra 3 giorni", "2026-12-04"],
    ["tra un giorno", "2026-12-02"],
    ["fra due settimane", "2026-12-15"],
    ["tra una settimana", "2026-12-08"],
    ["tra 6 mesi", "2027-06-01"],
  ])("counts %s", (phrase, expected) => {
    expect(due(`Follow up ${phrase}`)).toBe(expected);
  });

  it("clamps month arithmetic to the end of the month", () => {
    expect(due("Renew in 1 month", "2027-01-31")).toBe("2027-02-28");
  });

  it.each([
    ["next week", "2026-12-07"],
    ["settimana prossima", "2026-12-07"],
    ["la prossima settimana", "2026-12-07"],
    ["next month", "2027-01-01"],
    ["mese prossimo", "2027-01-01"],
    ["this weekend", "2026-12-05"],
    ["questo weekend", "2026-12-05"],
    ["next weekend", "2026-12-12"],
  ])("plans %s", (phrase, expected) => {
    expect(due(`Clean garage ${phrase}`)).toBe(expected);
  });

  it("treats this weekend as today on a weekend", () => {
    expect(due("Hike this weekend", "2026-12-06")).toBe("2026-12-06");
  });

  it.each([
    ["2027-01-15", "2027-01-15"],
    ["25/12", "2026-12-25"],
    ["12/3", "2027-03-12"],
    ["1/12", "2026-12-01"],
    ["5/1/2027", "2027-01-05"],
    ["5/1/27", "2027-01-05"],
    ["dec 5", "2026-12-05"],
    ["Dec 5th", "2026-12-05"],
    ["december 25", "2026-12-25"],
    ["5 dec", "2026-12-05"],
    ["5 dic", "2026-12-05"],
    ["5 dicembre 2027", "2027-12-05"],
    ["il 3 gennaio", "2027-01-03"],
    ["1 jan", "2027-01-01"],
    ["nov 30", "2027-11-30"],
    ["march 3, 2028", "2028-03-03"],
    ["29 feb", "2028-02-29"],
  ])("reads the date %s", (phrase, expected) => {
    expect(due(`Book flights ${phrase}`)).toBe(expected);
  });

  it.each(["2026-02-30", "31/2", "32 dec", "dec 40"])(
    "ignores the impossible date %s",
    (phrase) => {
      const parsed = parseTaskInput(`Book flights ${phrase}`, { today });

      expect(parsed.due).toBeNull();
      expect(parsed.title).toBe(`Book flights ${phrase}`);
    },
  );

  it("drops a leading preposition with the date", () => {
    expect(parseTaskInput("Report due friday", { today }).title).toBe("Report");
    expect(parseTaskInput("Send invoice by tomorrow", { today }).title).toBe("Send invoice");
    expect(parseTaskInput("Pagare la bolletta entro venerdì", { today }).title).toBe(
      "Pagare la bolletta",
    );
  });

  it("does not read dates inside words", () => {
    for (const text of [
      "Domanda di rimborso",
      "Finish today's report",
      "Mondays are slow",
      "Sundays",
      "Fix the tomorrowland link",
      "Prepare ingredients mon",
    ])
      expect(due(text)).toBeNull();
  });

  it("takes the first date and keeps the others in the title", () => {
    const parsed = parseTaskInput("Move monday call to friday", { today });

    expect(parsed.due).toBe("2026-12-07");
    expect(parsed.title).toBe("Move call to friday");
  });

  it.each([
    ["!high", "high"],
    ["!h", "high"],
    ["!alta", "high"],
    ["!urgente", "high"],
    ["!!", "high"],
    ["!!!", "high"],
    ["!", "high"],
    ["!1", "high"],
    ["!low", "low"],
    ["!l", "low"],
    ["!bassa", "low"],
    ["!3", "low"],
    ["!normal", "normal"],
  ])("reads the priority %s", (marker, expected) => {
    const parsed = parseTaskInput(`Ship it ${marker}`, { today });

    expect(parsed.priority).toBe(expected);
    expect(parsed.title).toBe("Ship it");
  });

  it("reads a priority at the start of the line", () => {
    expect(parseTaskInput("!! Call the bank", { today })).toMatchObject({
      title: "Call the bank",
      priority: "high",
    });
  });

  it("ignores exclamation marks that belong to words", () => {
    const parsed = parseTaskInput("Done! Celebrate!!", { today });

    expect(parsed.priority).toBeNull();
    expect(parsed.title).toBe("Done! Celebrate!!");
  });

  it("matches existing lists case- and spacing-insensitively", () => {
    expect(parseTaskInput("Plan #WORK", { today, lists }).listId).toBe("work");
    expect(parseTaskInput("Write #deep-work", { today, lists }).listId).toBe("deep");
    expect(parseTaskInput("Write #deepwork", { today, lists }).listId).toBe("deep");
    expect(parseTaskInput("Lavatrice #casa domani", { today, lists })).toMatchObject({
      title: "Lavatrice",
      listId: "casa",
      due: "2026-12-02",
    });
  });

  it("keeps unknown tags in the title", () => {
    expect(parseTaskInput("Read #random tomorrow", { today, lists })).toMatchObject({
      title: "Read #random",
      listId: null,
      due: "2026-12-02",
    });
  });

  it("keeps a dismissed phrase literal, and its words unread", () => {
    expect(
      parseTaskInput("Watch Tomorrow Never Dies", {
        today,
        ignore: [taskTokenKey("due", "Tomorrow")],
      }),
    ).toMatchObject({ title: "Watch Tomorrow Never Dies", due: null, tokens: [] });

    const parsed = parseTaskInput("Read The Day After Tomorrow friday", {
      today,
      ignore: new Set([taskTokenKey("due", "The Day After Tomorrow")]),
    });

    expect(parsed.due).toBe("2026-12-04");
    expect(parsed.title).toBe("Read The Day After Tomorrow");
  });

  it("returns an empty title when everything was understood", () => {
    expect(parseTaskInput("tomorrow !high", { today })).toMatchObject({
      title: "",
      due: "2026-12-02",
      priority: "high",
    });
  });

  it("reports token offsets in the input", () => {
    const text = "Call Anna domani !! #casa";
    const parsed = parseTaskInput(text, { today, lists });

    for (const token of parsed.tokens) expect(text.slice(token.start, token.end)).toBe(token.text);
  });

  it("tidies punctuation left behind", () => {
    expect(parseTaskInput("Call Anna, tomorrow", { today }).title).toBe("Call Anna");
    expect(parseTaskInput("tomorrow: call Anna", { today }).title).toBe("call Anna");
  });
});
