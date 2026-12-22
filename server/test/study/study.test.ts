import { Hono } from "hono";
import { expect, it } from "vite-plus/test";
import type {
  ServerEvent,
  StudyGoals,
  StudySessionInput,
  StudySubjectInput,
  StudyTimer,
  StudyTimerUpdate,
} from "@brain/shared";

import { EventHub } from "../../src/events/hub.ts";
import { registerStudyRoutes } from "../../src/http/routes/study.ts";
import { openStudyStore } from "../../src/study/store.ts";

type Body = StudySubjectInput | StudySessionInput | StudyTimerUpdate | StudyGoals;

// 00:30 on the 6th in Rome, still the 5th in UTC.
const NOW = new Date("2026-03-05T23:30:00Z");

function setup() {
  const store = openStudyStore(":memory:", { timezone: "Europe/Rome", now: () => NOW });
  const hub = new EventHub();
  const app = new Hono();
  const events: ServerEvent[] = [];
  hub.subscribe((event) => events.push(event));
  registerStudyRoutes(app, store, hub);

  const post = (path: string, body?: Body) =>
    app.request(`/api/study/${path}`, {
      method: "POST",
      body: JSON.stringify(body ?? {}),
      headers: { "Content-Type": "application/json" },
    });

  return { store, events, post };
}

const timer = (over: Partial<StudyTimer> = {}): StudyTimer => ({
  mode: "pomodoro",
  subjectId: null,
  phase: "focus",
  focusMinutes: 25,
  breakMinutes: 5,
  runningSince: NOW.getTime(),
  elapsedMs: 0,
  startedAt: NOW.getTime(),
  rounds: 0,
  ...over,
});

it("keeps subjects with their exams in order, and answers 404 for one that is gone", async () => {
  const { store, events, post } = setup();

  const response = await post("subjects", {
    name: " Botany ",
    color: "teal",
    exams: ["2026-07-01", "2026-06-10", "2026-07-01"],
  });

  expect(response.status).toBe(201);
  expect(store.state().subjects).toMatchObject([
    { name: "Botany", exams: ["2026-06-10", "2026-07-01"], archived: false },
  ]);
  expect(events).toEqual([{ type: "study" }]);
  expect((await post("subjects/none", { name: "Botany", color: "teal" })).status).toBe(404);
  expect((await post("subjects", { name: "", color: "teal" })).status).toBe(400);
  expect(events).toHaveLength(1);
});

it("keeps the time studied when its subject is removed", async () => {
  const { store, post } = setup();
  const subject = store.saveSubject({ name: "Botany", color: "teal" });
  const subjectId = subject?.id ?? "";

  await post("sessions", { subjectId, day: "2026-03-04", minutes: 50, mode: "manual" });
  expect(store.state().sessions).toMatchObject([{ subjectId, minutes: 50 }]);
  expect((await post(`subjects/${subjectId}/remove`)).status).toBe(200);
  expect(store.state().sessions).toMatchObject([{ subjectId: null, minutes: 50 }]);
});

it("records a finished round once, even when two devices report it", async () => {
  const { store, post } = setup();

  expect((await post("timer", { baseVersion: 0, timer: timer() })).status).toBe(200);

  const finished: StudyTimerUpdate = {
    baseVersion: 1,
    timer: timer({ phase: "break", rounds: 1 }),
    log: { subjectId: null, minutes: 25, mode: "pomodoro", startedAt: NOW.getTime() },
  };

  expect((await post("timer", finished)).status).toBe(200);
  expect((await post("timer", finished)).status).toBe(409);
  // The day is the owner's, not the server's.
  expect(store.state().sessions).toMatchObject([{ day: "2026-03-06", minutes: 25 }]);
  expect(store.state()).toMatchObject({
    today: "2026-03-06",
    clock: { version: 2, timer: { phase: "break", rounds: 1 } },
  });
});

it("remembers the goals and refuses impossible ones", async () => {
  const { store, post } = setup();

  expect((await post("goals", { dailyMinutes: 120, weeklyMinutes: 600 })).status).toBe(200);
  expect((await post("goals", { dailyMinutes: 9000, weeklyMinutes: 600 })).status).toBe(400);
  expect(store.state().goals).toEqual({ dailyMinutes: 120, weeklyMinutes: 600 });
});
