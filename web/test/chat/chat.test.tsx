import { chooseOption } from "../choose-option.ts";
import { act, cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vite-plus/test";

import { chatKeys } from "../../src/lib/chat.ts";
import { mediaAt } from "../fixtures.ts";
import { changedRun, completedDetail, messageFixture, runFixture, setupChat } from "./fixtures.tsx";

beforeEach(() => vi.stubGlobal("matchMedia", mediaAt(1200)));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function composer() {
  const input = await screen.findByRole("textbox", { name: "Draft" });
  await waitFor(() =>
    expect(screen.getByRole("combobox", { name: "Chat model" }).hasAttribute("disabled")).toBe(
      false,
    ),
  );

  return input;
}

describe("Chat composer", () => {
  it("sends text, attachments and model, clears the dock draft, and stops the run", async () => {
    const { requests } = setupChat();
    await composer();
    fireEvent.click(screen.getByRole("button", { name: "Prefill" }));
    await chooseOption("Chat model", "Claude / Opus");
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Chat model" }).textContent).toContain(
        "Claude / Opus",
      ),
    );
    expect(requests).toContainEqual({
      path: "/api/threads/t1",
      method: "PATCH",
      body: JSON.stringify({ model: "deep" }),
    });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Stop" });
    expect(requests).toContainEqual({
      path: "/api/threads/t1/messages",
      method: "POST",
      body: JSON.stringify({
        text: "Explain [[garden]]",
        attachments: ["notes/garden.md"],
        model: "deep",
      }),
    });
    expect(screen.getByLabelText("Dock draft").textContent).toBe("");
    fireEvent.click(screen.getByRole("button", { name: "Stop" }));
    await screen.findByText("Stopped");
    expect(
      requests.some((request) => request.path === "/api/runs/r1/stop" && request.method === "POST"),
    ).toBe(true);
  });

  it("prefills without sending and removes a context chip", async () => {
    const { requests } = setupChat();
    await composer();
    fireEvent.click(screen.getByRole("button", { name: "Prefill" }));
    expect(screen.getByRole("textbox").getAttribute("readonly")).toBeNull();
    expect(screen.getByLabelText("Dock draft").textContent).toBe("Explain [[garden]]");
    expect(screen.getByRole("list", { name: "Attachments" }).textContent).toContain(
      "notes/garden.md",
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove notes/garden.md" }));
    expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull();
    expect(requests.every((request) => request.method === "GET")).toBe(true);
    expect(screen.queryByRole("button", { name: "Dictate message" })).toBeNull();
  });

  it("focuses with /, sends on desktop Enter, and keeps Shift+Enter as a newline", async () => {
    const { requests } = setupChat();
    const input = await composer();
    fireEvent.keyDown(window, { key: "/" });
    expect(document.activeElement).toBe(input);
    const user = userEvent.setup();
    await user.type(input, "First{Shift>}{Enter}{/Shift}Second");
    expect(screen.getByLabelText("Dock draft").textContent).toBe("First\nSecond");
    expect(requests.some((request) => request.method === "POST")).toBe(false);
    await user.keyboard("{Enter}");
    await screen.findByRole("button", { name: "Stop" });
  });

  it("phone Enter makes a newline and the Send button submits", async () => {
    vi.stubGlobal("matchMedia", mediaAt(390));
    const { requests } = setupChat();
    const input = await composer();
    const user = userEvent.setup();
    await user.type(input, "First{Enter}Second");
    expect(screen.getByLabelText("Dock draft").textContent).toBe("First\nSecond");
    expect(requests.some((request) => request.method === "POST")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Stop" });
  });

  it("retains the draft after a failed send", async () => {
    const { state } = setupChat({ failure: "Try later" });
    const input = await composer();
    fireEvent.change(input, { target: { value: "Keep this" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Try later");
    expect(screen.getByLabelText("Dock draft").textContent).toBe("Keep this");
    state.failure = null;
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Stop" });
  });

  it.each(["SpeechRecognition", "webkitSpeechRecognition"] as const)(
    "dictates through %s only when supported",
    async (key) => {
      type Recognition = InstanceType<NonNullable<Window["SpeechRecognition"]>>;

      const sessions: Recognition[] = [];

      class Speech implements Recognition {
        onresult: Recognition["onresult"] = null;
        onend: Recognition["onend"] = null;
        start() {
          sessions.push(this);
        }
        abort() {
          this.onend?.();
        }
        addEventListener() {}
      }

      vi.stubGlobal(key, Speech);
      setupChat();
      const input = await composer();
      fireEvent.change(input, { target: { value: "Draft" } });
      fireEvent.click(screen.getByRole("button", { name: "Dictate message" }));

      function result(session: Recognition | null) {
        if (!session) throw new Error("Speech did not start");
        session.onresult?.({ results: [[{ transcript: "spoken words" }]] });
      }

      act(() => result(sessions[0] ?? null));
      expect(screen.getByLabelText("Dock draft").textContent).toBe("Draft spoken words");
    },
  );
});

describe("Live conversation", () => {
  it("appends text, counts tool kinds, and replaces the stream with the final message", async () => {
    const { emit } = setupChat();
    await composer();
    emit({ type: "run", run: { ...runFixture, status: "running" } });
    await screen.findByRole("button", { name: "Stop" });
    emit({ type: "run-text", threadId: "t1", runId: "r1", text: "Hello" });
    expect(await screen.findByText("Hello")).toBeTruthy();
    emit({ type: "run-text", threadId: "t1", runId: "r1", text: " **garden**" });
    expect(await screen.findByText("garden")).toHaveProperty("tagName", "STRONG");
    expect(
      screen.getByRole("article", { name: "Assistant message" }).getAttribute("aria-live"),
    ).toBe("polite");

    for (const [id, kind] of [
      ["a", "read"],
      ["b", "read"],
      ["c", "edit"],
      ["d", "check"],
    ] as const) {
      emit({
        type: "run-tool",
        threadId: "t1",
        runId: "r1",
        step: { id, name: kind, kind, summary: `${kind} notes/garden.md` },
      });
    }

    const trace = await screen.findByText("4 steps · read 2, edit 1, check");
    expect(trace.closest("button")?.getAttribute("aria-expanded")).toBe("false");
    fireEvent.click(trace);
    expect(screen.getAllByText("read notes/garden.md")).toHaveLength(2);
    emit({ type: "message", message: { ...messageFixture, text: "Final answer", tools: [] } });
    await screen.findByText("Final answer");
    expect(screen.queryByText("Hello")).toBeNull();
    expect(screen.getAllByRole("article", { name: "Assistant message" })).toHaveLength(1);
    emit({ type: "run", run: runFixture });
    await waitFor(() => expect(screen.queryByRole("button", { name: "Stop" })).toBeNull());
    expect(screen.queryByRole("region", { name: /changes/ })).toBeNull();
  });

  it("shows queued, checking, fallback, failed and stopped status", async () => {
    const { emit } = setupChat();
    await composer();
    emit({ type: "run", run: { ...runFixture, status: "queued" } });
    await screen.findByText("waiting for the previous run");
    emit({
      type: "run",
      run: {
        ...runFixture,
        status: "landing",
        provider: "codex",
        fallbackReason: "Claude limit reached",
      },
    });
    await screen.findByText("checking");
    await screen.findByText("via Codex: Claude limit reached");
    emit({
      type: "run",
      run: { ...runFixture, status: "failed", error: "Check could not finish" },
    });
    await screen.findByText("Failed: Check could not finish");
    emit({ type: "run", run: { ...runFixture, status: "stopped" } });
    await screen.findByText("Stopped");
  });

  it("resolves wikilinks to item chips and keeps missing targets red", async () => {
    const initial = completedDetail();
    initial.messages = [{ ...messageFixture, text: "Read [[garden]] and [[missing]]." }];
    setupChat({ initial });
    const link = await screen.findByRole("link", { name: "The garden" });
    expect(link.getAttribute("href")).toBe("/items/notes/garden.md");
    expect(link.className).toContain("bg-muted");
    expect(screen.getByText("missing").className).toContain("text-destructive");
  });

  it("leaves the phone chat when a wikilink is opened", async () => {
    vi.stubGlobal("matchMedia", mediaAt(390));
    const initial = completedDetail();
    initial.messages = [{ ...messageFixture, text: "[[garden]]" }];
    const { router } = setupChat({ initial });
    fireEvent.click(await screen.findByRole("link", { name: "The garden" }));
    await screen.findByText("Opened item");
    expect(router.state.location.pathname).toBe("/items/notes/garden.md");
  });
});

describe("Changes", () => {
  it("opens the unified diff and undoes an applied run", async () => {
    const { requests } = setupChat({ initial: completedDetail(changedRun("applied")) });
    const card = await screen.findByRole("region", { name: "Applied changes" });
    expect(card.textContent).toContain("Applied · 1 files +3 −1 · ✓ checks");
    fireEvent.click(within(card).getByRole("button", { name: "View diff" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText("+new line")).toHaveProperty(
      "className",
      "block text-primary",
    );
    expect(within(dialog).getByText("-old line").className).toContain("text-destructive");
    expect(requests.some((request) => request.path === "/api/runs/r1/diff")).toBe(true);
    fireEvent.click(within(dialog).getByRole("button", { name: "Close" }));
    fireEvent.click(within(card).getByRole("button", { name: "Undo" }));
    expect(await screen.findByRole("button", { name: "Undone" })).toHaveProperty("disabled", true);
    expect(requests).toContainEqual({
      path: "/api/ops/undo",
      method: "POST",
      body: JSON.stringify({ commit: "abcdef1234" }),
    });
  });

  it.each(["Approve", "Reject"] as const)("shows review reasons and sends %s", async (action) => {
    const { requests } = setupChat({ initial: completedDetail(changedRun("needs_review")) });
    const card = await screen.findByRole("region", { name: "Needs review changes" });
    expect(card.className).toContain("border-warning");
    expect(within(card).getByText("deletes a file")).toBeTruthy();
    expect(within(card).getByText("Requires approval")).toBeTruthy();
    fireEvent.click(within(card).getByRole("button", { name: action }));
    await screen.findByRole("region", {
      name: action === "Approve" ? "Applied changes" : "Rejected changes",
    });
    expect(
      requests.some(
        (request) =>
          request.path === `/api/runs/r1/${action.toLowerCase()}` && request.method === "POST",
      ),
    ).toBe(true);
  });

  it("mutes superseded changes and omits review and undo controls", async () => {
    setupChat({ initial: completedDetail(changedRun("superseded")) });
    const card = await screen.findByRole("region", { name: "Superseded changes" });
    expect(card.className).toContain("text-muted-foreground");
    expect(within(card).queryByRole("button", { name: "Approve" })).toBeNull();
    expect(within(card).queryByRole("button", { name: "Undo" })).toBeNull();
  });
});

describe("Threads", () => {
  it("collapses the desktop list, selects through the URL, and creates a new thread", async () => {
    const { requests, router } = setupChat({ path: "/chat" });
    const input = await composer();
    expect(screen.queryByRole("list", { name: "Recent threads" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Threads" }));
    const list = await screen.findByRole("list", { name: "Recent threads" });
    expect(list.querySelector("time")?.dateTime).toBeTruthy();
    fireEvent.click(within(list).getByRole("button", { name: /^Garden notes/ }));
    await waitFor(() => expect(router.state.location.searchStr).toBe("?thread=t1"));
    fireEvent.click(screen.getByRole("button", { name: "Threads" }));
    fireEvent.click(screen.getByRole("button", { name: "New thread" }));
    await waitFor(() => expect(router.state.location.searchStr).toBe("?thread=t2"));
    // An empty new thread starts from the vault's suggestions, not a blank pane.
    expect(await screen.findByRole("list", { name: "Suggestions" })).toBeTruthy();
    fireEvent.change(input, { target: { value: "New question" } });
    expect(requests.some((request) => request.path.endsWith("/messages"))).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Stop" });
    expect(router.state.location.searchStr).toBe("?thread=t2");
    expect(
      requests.some((request) => request.path === "/api/threads" && request.method === "POST"),
    ).toBe(true);
  });

  it("opens a phone sheet and marks a running thread", async () => {
    vi.stubGlobal("matchMedia", mediaAt(390));
    const { emit } = setupChat();
    await composer();
    emit({ type: "run", run: { ...runFixture, status: "running" } });
    await screen.findByRole("button", { name: "Stop" });
    fireEvent.click(screen.getByRole("button", { name: "Threads" }));
    const sheet = await screen.findByRole("dialog", { name: "Threads" });
    expect(await within(sheet).findByLabelText("Run active")).toBeTruthy();
    fireEvent.click(within(sheet).getByRole("button", { name: /^Garden notes/ }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("keeps pane selection in memory", async () => {
    const { client, router } = setupChat({ path: "/pane" });
    await composer();
    fireEvent.click(screen.getByRole("button", { name: "Threads" }));
    fireEvent.click(await screen.findByRole("button", { name: /^Garden notes/ }));
    await screen.findByRole("heading", { name: "Garden notes" });
    expect(router.state.location.searchStr).toBe("");
    expect(client.getQueryData(chatKeys.selection)).toBe("t1");
  });
});

describe("Chat integration edges", () => {
  it("creates a conversation before the first send and saves its chosen model", async () => {
    const { requests, router } = setupChat({ path: "/chat" });
    await composer();
    await chooseOption("Chat model", "Claude / Opus");
    await waitFor(() =>
      expect(screen.getByRole("combobox", { name: "Chat model" }).textContent).toContain(
        "Claude / Opus",
      ),
    );
    expect(router.state.location.searchStr).toBe("?thread=t2");
    expect(requests).toContainEqual({
      path: "/api/threads/t2",
      method: "PATCH",
      body: JSON.stringify({ model: "deep" }),
    });
    expect(requests.some((request) => request.path.endsWith("/messages"))).toBe(false);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "A question" } });
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Stop" });
    expect(requests).toContainEqual({
      path: "/api/threads/t2/messages",
      method: "POST",
      body: JSON.stringify({ text: "A question", attachments: [], model: "deep" }),
    });
  });

  it("creates a conversation on first send without sending a prefill automatically", async () => {
    const { requests, router } = setupChat({ path: "/chat" });
    await composer();
    fireEvent.click(screen.getByRole("button", { name: "Prefill" }));
    expect(requests.some((request) => request.method !== "GET")).toBe(false);
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Stop" });
    expect(router.state.location.searchStr).toBe("?thread=t2");
    expect(requests).toContainEqual({ path: "/api/threads", method: "POST", body: "{}" });
  });

  it("preserves the selected phone thread through the dock's navigation callback", async () => {
    vi.stubGlobal("matchMedia", mediaAt(390));
    const { requests, router } = setupChat();
    const input = await composer();
    const user = userEvent.setup();
    await user.type(input, "Keep this conversation");
    await waitFor(() => expect(router.state.location.searchStr).toBe("?thread=t1"));
    fireEvent.click(screen.getByRole("button", { name: "Send" }));
    await screen.findByRole("button", { name: "Stop" });
    expect(requests).toContainEqual({
      path: "/api/threads/t1/messages",
      method: "POST",
      body: JSON.stringify({ text: "Keep this conversation", attachments: [], model: "default" }),
    });
    expect(
      requests.some((request) => request.path === "/api/threads" && request.method === "POST"),
    ).toBe(false);
  });

  it("attaches the current item once and allows removing it", async () => {
    setupChat({ path: "/items/notes/garden.md" });
    await composer();
    expect(screen.getByRole("list", { name: "Attachments" }).textContent).toContain(
      "notes/garden.md",
    );
    fireEvent.click(screen.getByRole("button", { name: "Remove notes/garden.md" }));
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "No context" } });
    expect(screen.queryByRole("list", { name: "Attachments" })).toBeNull();
  });

  it("refetches the thread when a live run finishes", async () => {
    const { emit, requests } = setupChat();
    await composer();

    const reads = () =>
      requests.filter((request) => request.path === "/api/threads/t1" && request.method === "GET")
        .length;

    const before = reads();
    emit({ type: "run", run: { ...runFixture, status: "running" } });
    await screen.findByRole("button", { name: "Stop" });
    emit({ type: "run", run: runFixture });
    await waitFor(() => expect(reads()).toBeGreaterThan(before));
  });
});

it("keeps streamed text and tool steps across a thread refetch", async () => {
  const { client, emit } = setupChat();
  await composer();
  emit({ type: "run", run: { ...runFixture, status: "running" } });
  await screen.findByRole("button", { name: "Stop" });
  emit({ type: "run-text", threadId: "t1", runId: "r1", text: "Still writing" });
  emit({
    type: "run-tool",
    threadId: "t1",
    runId: "r1",
    step: { id: "step", name: "Read", kind: "read", summary: "Read a note" },
  });
  await screen.findByText("Still writing");
  await act(() => client.invalidateQueries({ queryKey: chatKeys.thread("t1", false) }));
  expect(screen.getByText("Still writing")).toBeTruthy();
  expect(screen.getByText("1 steps · read 1")).toBeTruthy();
});

it("lets a dictation error be dismissed while preserving the draft", async () => {
  type Recognition = InstanceType<NonNullable<Window["SpeechRecognition"]>>;

  class UnavailableSpeech implements Recognition {
    onresult: Recognition["onresult"] = null;
    onend: Recognition["onend"] = null;
    start() {
      throw new Error("Permission unavailable");
    }
    abort() {}
    addEventListener() {}
  }

  vi.stubGlobal("SpeechRecognition", UnavailableSpeech);
  setupChat();
  await composer();
  fireEvent.change(screen.getByRole("textbox", { name: "Draft" }), {
    target: { value: "Keep my draft" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Dictate message" }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Dismiss error" }));
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.getByLabelText("Dock draft").textContent).toBe("Keep my draft");
});
