import { randomUUID } from "node:crypto";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { ProviderNameSchema, todayIn } from "@brain/shared";
import type {
  Message,
  ModelChoice,
  ProviderName,
  Run,
  SendMessageRequest,
  SendMessageResult,
  FileDiff,
  Thread,
  ToolStep,
  UpdateThreadRequest,
} from "@brain/shared";
import { agentInstructions } from "../agent/instructions.ts";
import type { AgentProvider, RunRequest } from "../agent/provider.ts";
import type { Config } from "../config.ts";
import type { EventHub } from "../events/hub.ts";
import type { GitQueue } from "../git/queue.ts";
import { git } from "../git/run.ts";
import { createWorktreeCheckRunner } from "../index/check-runner.ts";
import { VaultIndex } from "../index/vault-index.ts";
import { BLOCKED_REASON, isSyncBlocked, land, runDiff } from "./landing.ts";
import type { LandRequest, LandingResult } from "./landing.ts";
import type { ChatStore, ThreadPatch } from "./store.ts";
import { seedPrompt } from "./transcript.ts";

const TITLE_LENGTH = 60;
const PIN_MINUTES = 30;
const BASE_TOOLS = ["Read", "Edit", "Write", "Glob", "Grep"];

export type ChatErrorKind = "not-found" | "conflict" | "invalid" | "sync-blocked";

/** A refusal the HTTP layer maps to a status code; anything else is a bug and stays an Error. */
export class ChatError extends Error {
  readonly kind: ChatErrorKind;

  constructor(kind: ChatErrorKind, message: string) {
    super(message);
    this.kind = kind;
  }
}

export interface RunManagerDeps {
  config: Config;
  store: ChatStore;
  queue: GitQueue;
  index: VaultIndex;
  hub: EventHub;
  providers: Map<ProviderName, AgentProvider>;
  worktreesDir: string;
  now?: () => Date;
  openWorktreeIndex?: (root: string) => Promise<VaultIndex>;
}

type StreamEnd =
  | { kind: "done" }
  | { kind: "aborted" }
  | { kind: "incomplete" }
  | { kind: "error"; unavailable: boolean; message: string; retryAfter: string | null };

interface Attempt {
  text: string;
  tools: ToolStep[];
  end: StreamEnd;
}

function firstLine(text: string): string {
  const line = text
    .split(/\r?\n/)
    .map((entry) => entry.trim())
    .find((entry) => entry !== "");

  return (line ?? "").slice(0, TITLE_LENGTH).trimEnd();
}

function capitalised(name: string): string {
  return name.charAt(0).toUpperCase() + name.slice(1);
}

export class RunManager {
  private readonly deps: RunManagerDeps;
  private readonly waiting: string[] = [];
  private active: { runId: string; controller: AbortController } | null = null;
  private draining = false;
  private loop: Promise<void> = Promise.resolve();
  private closing = false;
  private readonly approvals = new Set<Promise<Run>>();

  constructor(deps: RunManagerDeps) {
    this.deps = deps;
  }

  async start(): Promise<void> {
    await this.recover();

    for (const run of this.deps.store.runsWithStatus(["queued"])) this.waiting.push(run.id);
    this.kick();
  }

  createThread(title: string | undefined): Thread {
    const now = this.iso();

    const thread: Thread = {
      id: randomUUID(),
      title: title ?? "",
      model: "default",
      pinnedProvider: null,
      pinnedUntil: null,
      createdAt: now,
      updatedAt: now,
    };

    this.deps.store.createThread(thread);
    this.deps.hub.publish({ type: "threads" });

    return thread;
  }

  deleteThread(id: string): void {
    if (!this.deps.store.getThread(id)) throw new ChatError("not-found", "Thread not found");
    const runs = this.deps.store.listRuns(id);

    if (
      runs.some(
        (run) =>
          ["queued", "running", "landing", "needs_review"].includes(run.status) ||
          (run.status !== "superseded" && this.deps.store.worktreeOf(run.id)),
      )
    )
      throw new ChatError(
        "conflict",
        "Stop the conversation and resolve pending changes before deleting it",
      );
    this.deps.store.deleteThread(id);
    this.deps.hub.publish({ type: "threads" });
  }

  updateThread(id: string, patch: UpdateThreadRequest): Thread {
    const changes: ThreadPatch = { updatedAt: this.iso() };

    if (patch.model) this.assertModelAvailable(patch.model);

    if (patch.title !== undefined) changes.title = patch.title;

    if (patch.model !== undefined) changes.model = patch.model;

    if (patch.pinnedProvider !== undefined) {
      changes.pinnedProvider = patch.pinnedProvider;
      changes.pinnedUntil = null;
    }

    const thread = this.deps.store.updateThread(id, changes);

    if (!thread) throw new ChatError("not-found", "Thread not found");

    this.deps.hub.publish({ type: "threads" });

    return thread;
  }

  send(threadId: string, request: SendMessageRequest): SendMessageResult {
    if (this.closing) throw new ChatError("conflict", "Run manager is shutting down");
    const { store } = this.deps;
    const thread = store.getThread(threadId);

    if (!thread) throw new ChatError("not-found", "Thread not found");

    if (this.deps.providers.size === 0)
      throw new ChatError("invalid", "Chat is disabled: no agent provider is configured");
    const now = this.iso();
    const model: ModelChoice = request.model ?? thread.model;

    this.assertModelAvailable(model);
    const latest = store.listRuns(threadId).at(-1);
    const continued = latest?.status === "needs_review" ? latest : null;

    const message: Message = {
      id: randomUUID(),
      threadId,
      role: "user",
      text: request.text,
      attachments: request.attachments,
      runId: null,
      tools: [],
      createdAt: now,
    };

    store.addMessage(message);

    const touched: ThreadPatch = { model, updatedAt: now };

    if (thread.title === "") touched.title = firstLine(request.text);
    const updated = store.updateThread(threadId, touched);

    const provider = this.chooseProvider(updated ?? thread);

    const run: Run = {
      id: randomUUID(),
      threadId,
      messageId: message.id,
      status: "queued",
      provider,
      model: this.modelFor(provider, model) ?? "default",
      continues: continued?.id ?? null,
      fallbackReason: null,
      createdAt: now,
      startedAt: null,
      finishedAt: null,
      change: null,
      error: null,
    };

    store.createRun(run, continued ? store.worktreeOf(continued.id) : null);
    this.deps.hub.publish({ type: "message", message });

    if (continued) this.patchRun(continued.id, { status: "superseded" });
    this.deps.hub.publish({ type: "run", run });
    this.waiting.push(run.id);
    this.kick();

    return { message, run };
  }

  stop(runId: string): Run {
    const run = this.requireRun(runId);
    const stopped = { status: "stopped", finishedAt: this.iso() } as const;

    if (run.status === "queued") {
      this.waiting.splice(this.waiting.indexOf(runId), 1);
      const result = this.patchRun(runId, stopped);

      if (run.continues) this.patchRun(run.continues, { status: "needs_review" });

      return result;
    }

    if (run.status === "running" && this.active?.runId === runId) {
      const result = this.patchRun(runId, stopped);
      this.active.controller.abort();

      return result;
    }

    throw new ChatError("conflict", "Run is not running");
  }

  async approve(runId: string): Promise<Run> {
    if (this.closing) throw new ChatError("conflict", "Run manager is shutting down");
    const run = this.requireRun(runId);

    if (run.status !== "needs_review") throw new ChatError("conflict", "Run is not in review");

    if (this.deps.queue.blocked) throw new ChatError("sync-blocked", BLOCKED_REASON);
    const worktree = this.deps.store.worktreeOf(runId);
    this.patchRun(runId, { status: "landing" });

    const approval = (async () => {
      try {
        if (!worktree || !(await exists(worktree)))
          throw new ChatError("conflict", "The run's worktree is gone");
        const result = await this.landing(run, worktree, true);

        return await this.finish(run, worktree, result);
      } catch (error) {
        const failure = error instanceof Error ? error : new Error("Unknown failure");
        this.patchRun(runId, { status: "needs_review", change: this.withReason(run, failure) });

        throw isSyncBlocked(failure) ? new ChatError("sync-blocked", BLOCKED_REASON) : failure;
      }
    })();

    this.approvals.add(approval);
    void approval.finally(() => this.approvals.delete(approval)).catch(() => {});

    return approval;
  }

  async reject(runId: string): Promise<Run> {
    const run = this.requireRun(runId);

    if (run.status !== "needs_review") throw new ChatError("conflict", "Run is not in review");
    const result = this.patchRun(runId, { status: "rejected", finishedAt: this.iso() });
    await this.discard(runId);

    return result;
  }

  async undo(commit: string): Promise<{ commit: string }> {
    const { queue, store, config } = this.deps;

    const resolved = await git(config.vaultPath, [
      "rev-parse",
      "--verify",
      "--end-of-options",
      `${commit}^{commit}`,
    ]);

    if (resolved.code !== 0) throw new ChatError("not-found", "Commit not found");
    const full = resolved.stdout.trim();

    try {
      await queue.commitStray();
      await queue.pull();
      const result = await queue.revert(full);

      if (!result.ok) {
        throw new ChatError(
          result.reason === "conflict"
            ? "conflict"
            : result.reason === "not-found"
              ? "not-found"
              : "invalid",
          result.message,
        );
      }

      const made = store.runsWithStatus(["applied"]).find((run) => run.change?.commit === full);

      if (made?.change)
        this.patchRun(made.id, { change: { ...made.change, undoCommit: result.commit } });
      await this.reloadIndex();

      try {
        await queue.push();
      } catch {
        // A failed push does not undo a successful local revert.
      }

      return { commit: result.commit };
    } catch (error) {
      if (error instanceof Error && isSyncBlocked(error))
        throw new ChatError("sync-blocked", BLOCKED_REASON);

      throw error;
    }
  }

  async diff(runId: string): Promise<FileDiff[]> {
    const run = this.requireRun(runId);

    return runDiff(this.deps, run, this.deps.store.worktreeOf(runId));
  }

  /** Resolves when no run is queued or running. */
  async idle(): Promise<void> {
    while (this.draining) await this.loop;
  }

  async close(): Promise<void> {
    this.closing = true;
    const active = this.active;

    if (active) {
      const run = this.deps.store.getRun(active.runId);

      if (run?.status === "running") this.stop(active.runId);
      else active.controller.abort();
    }

    for (const runId of this.waiting.splice(0)) {
      const run = this.deps.store.getRun(runId);

      if (run?.status === "queued") this.stop(runId);
    }

    await this.idle();
    await Promise.allSettled(this.approvals);
  }

  private iso(): string {
    return (this.deps.now?.() ?? new Date()).toISOString();
  }

  private requireRun(runId: string): Run {
    const run = this.deps.store.getRun(runId);

    if (!run) throw new ChatError("not-found", "Run not found");

    return run;
  }

  private patchRun(runId: string, patch: Parameters<ChatStore["updateRun"]>[1]): Run {
    const run = this.deps.store.updateRun(runId, patch);

    if (!run) throw new ChatError("not-found", "Run not found");
    this.deps.hub.publish({ type: "run", run });

    return run;
  }

  private withReason(run: Run, error: Error): Run["change"] {
    const reason = isSyncBlocked(error)
      ? BLOCKED_REASON
      : `could not apply the change: ${error.message}`;

    return run.change
      ? { ...run.change, reviewReasons: [reason] }
      : {
          files: [],
          additions: 0,
          deletions: 0,
          newProblems: [],
          reviewReasons: [reason],
          commit: null,
          undoCommit: null,
        };
  }

  private order(): ProviderName[] {
    const names = this.deps.config.agentProviders.flatMap((name) => {
      const parsed = ProviderNameSchema.safeParse(name);

      return parsed.success && this.deps.providers.has(parsed.data) ? [parsed.data] : [];
    });

    return names.length ? names : [...this.deps.providers.keys()];
  }

  private assertModelAvailable(model: ModelChoice): void {
    if (model.startsWith("codex") && !this.deps.providers.has("codex"))
      throw new ChatError("invalid", "Codex is not configured");

    if (model.startsWith("claude:") && !this.deps.providers.has("claude"))
      throw new ChatError("invalid", "Claude is not configured");
  }

  private chooseProvider(thread: Thread): ProviderName {
    if (thread.model.startsWith("codex") && this.deps.providers.has("codex")) return "codex";

    if (thread.model.startsWith("claude:") && this.deps.providers.has("claude")) return "claude";
    const pinned = thread.pinnedProvider;
    const until = thread.pinnedUntil === null ? Infinity : Date.parse(thread.pinnedUntil);

    if (pinned && this.deps.providers.has(pinned) && until > this.now()) return pinned;

    return this.order()[0] ?? "fake";
  }

  private now(): number {
    return (this.deps.now?.() ?? new Date()).getTime();
  }

  private modelFor(provider: ProviderName, choice: ModelChoice): string | null {
    if (provider === "claude")
      return choice.startsWith("claude:")
        ? choice.slice(7)
        : choice === "deep"
          ? this.deps.config.claudeDeepModel
          : this.deps.config.claudeModel;

    return provider === "codex"
      ? choice.startsWith("codex:")
        ? choice.slice(6)
        : this.deps.config.codexModel
      : null;
  }

  private kick(): void {
    if (this.draining) return;
    this.draining = true;
    this.loop = Promise.resolve()
      .then(() => this.drain())
      .catch((error) => {
        console.error("Run queue failed", error);
        this.draining = false;
      });
  }

  private async drain(): Promise<void> {
    try {
      for (let id = this.waiting.shift(); id !== undefined; id = this.waiting.shift()) {
        await this.execute(id);
      }
    } finally {
      this.draining = false;
    }
  }

  private async execute(runId: string): Promise<void> {
    const run = this.deps.store.getRun(runId);

    if (run?.status !== "queued") return;
    const controller = new AbortController();
    this.active = { runId, controller };

    try {
      await this.perform(run, controller);
    } catch (error) {
      console.error("Run failed", error);
      await this.fail(run, error instanceof Error ? error.message : String(error));
    } finally {
      this.active = null;
    }
  }

  private async perform(run: Run, controller: AbortController): Promise<void> {
    const { store, queue } = this.deps;
    const thread = store.getThread(run.threadId);
    const user = store.getMessage(run.messageId);

    if (!thread || !user) throw new Error("The run's thread or message is gone");

    if (
      thread.pinnedProvider &&
      thread.pinnedUntil !== null &&
      Date.parse(thread.pinnedUntil) <= this.now()
    )
      store.updateThread(thread.id, { pinnedProvider: null, pinnedUntil: null });
    const first = this.chooseProvider(store.getThread(thread.id) ?? thread);
    const order = this.order();
    const later = order.filter((name) => order.indexOf(name) > order.indexOf(first));
    const candidates = [first, ...later];
    this.patchRun(run.id, {
      status: "running",
      startedAt: this.iso(),
      provider: first,
      model: this.modelFor(first, thread.model) ?? "default",
    });

    let worktree = store.worktreeOf(run.id);

    if (!worktree) {
      worktree = join(this.deps.worktreesDir, run.id);
      await mkdir(this.deps.worktreesDir, { recursive: true });
      await queue.addWorktree(worktree, branchOf(worktree));
      store.setWorktree(run.id, worktree);
    }

    for (const [position, name] of candidates.entries()) {
      const provider = this.deps.providers.get(name);

      if (!provider) continue;
      const isLast = position === candidates.length - 1;

      if (controller.signal.aborted) return await this.stopped(run, worktree, null);
      const attempt = await this.stream(run, thread, user, name, provider, worktree, controller);

      if (attempt.end.kind === "aborted") return await this.stopped(run, worktree, attempt);

      if (attempt.end.kind === "done") {
        this.keepAnswer(run, attempt);

        return await this.landAfterRun(run, user, worktree, controller);
      }

      const end = attempt.end;
      const failed = end.kind === "error" ? end.message : "provider ended without finishing";

      if (end.kind !== "error" || !end.unavailable || isLast) return await this.fail(run, failed);

      const next = candidates[position + 1];

      if (next === undefined) return await this.fail(run, failed);
      const label = capitalised(name);
      const limit = end.retryAfter !== null || /limit|quota|usage/i.test(end.message);
      const retry = end.retryAfter === null ? Number.NaN : Date.parse(end.retryAfter);

      const until =
        retry > this.now()
          ? new Date(retry).toISOString()
          : new Date(this.now() + PIN_MINUTES * 60_000).toISOString();

      store.updateThread(thread.id, { pinnedProvider: next, pinnedUntil: until });
      await this.resetForFallback(run, worktree);
      this.patchRun(run.id, {
        provider: next,
        model: this.modelFor(next, thread.model) ?? "default",
        fallbackReason: limit ? `${label} limit reached` : `${label} unavailable`,
      });
    }
  }

  private async stream(
    run: Run,
    thread: Thread,
    user: Message,
    name: ProviderName,
    provider: AgentProvider,
    worktree: string,
    controller: AbortController,
  ): Promise<Attempt> {
    const { store, hub, index, config } = this.deps;
    const check = index.model.check;
    const sessionId = store.getSession(thread.id, name) ?? undefined;
    const all = store.listMessages(thread.id);

    const history = all.slice(
      0,
      all.findIndex((entry) => entry.id === user.id),
    );

    const request: RunRequest = {
      cwd: worktree,
      prompt:
        sessionId === undefined && history.length ? seedPrompt(history, user.text) : user.text,
      sessionId,
      model: this.modelFor(name, thread.model),
      appendSystemPrompt: agentInstructions({
        today: todayIn(config.timezone, this.deps.now?.() ?? new Date()),
        timezone: config.timezone,
        attachments: user.attachments,
        readonly: index.model.rules.readonly,
        check,
      }),
      allowedTools: BASE_TOOLS,
      signal: controller.signal,
    };

    const attempt: Attempt = { text: "", tools: [], end: { kind: "incomplete" } };

    try {
      for await (const event of provider.run(request)) {
        if (controller.signal.aborted) break;

        if (event.type === "text") {
          attempt.text += event.text;
          hub.publish({ type: "run-text", runId: run.id, threadId: thread.id, text: event.text });
        } else if (event.type === "tool") {
          attempt.tools.push(event.step);
          hub.publish({ type: "run-tool", runId: run.id, threadId: thread.id, step: event.step });
        } else if (event.type === "session") store.setSession(thread.id, name, event.sessionId);
        else if (event.type === "done") {
          attempt.end = { kind: "done" };
          break;
        } else {
          attempt.end = {
            kind: "error",
            unavailable: event.kind === "unavailable",
            message: event.message,
            retryAfter: event.retryAfter,
          };

          break;
        }
      }
    } catch (error) {
      attempt.end = {
        kind: "error",
        unavailable: false,
        message: error instanceof Error ? error.message : String(error),
        retryAfter: null,
      };
    }

    if (controller.signal.aborted) attempt.end = { kind: "aborted" };

    return attempt;
  }

  private keepAnswer(run: Run, attempt: Pick<Attempt, "text" | "tools">): void {
    if (attempt.text.trim() === "" && attempt.tools.length === 0) return;
    const now = this.iso();

    const message: Message = {
      id: randomUUID(),
      threadId: run.threadId,
      role: "assistant",
      text: attempt.text,
      attachments: [],
      runId: run.id,
      tools: attempt.tools,
      createdAt: now,
    };

    this.deps.store.addMessage(message);
    this.deps.store.updateThread(run.threadId, { updatedAt: now });
    this.deps.hub.publish({ type: "message", message });
  }

  private async landAfterRun(
    run: Run,
    user: Message,
    worktree: string,
    controller: AbortController,
  ): Promise<void> {
    if (controller.signal.aborted) return await this.stopped(run, worktree, null);
    this.patchRun(run.id, { status: "landing" });
    const result = await this.landing(run, worktree, false);
    await this.finish(run, worktree, result);
  }

  private landing(run: Run, worktree: string, approved: boolean): Promise<LandingResult> {
    const request: LandRequest = {
      worktree,
      branch: branchOf(worktree),
      message: "agent: update vault",
      approved,
      approvedReasons: run.change?.reviewReasons ?? [],
    };

    return land(
      {
        config: this.deps.config,
        queue: this.deps.queue,
        index: this.deps.index,
        openWorktreeIndex:
          this.deps.openWorktreeIndex ??
          openWithChecks(this.deps.config, this.deps.index, this.deps.now),
      },
      request,
    );
  }

  private async finish(run: Run, worktree: string, result: LandingResult): Promise<Run> {
    const finishedAt = this.iso();

    if (result.kind === "needs_review")
      return this.patchRun(run.id, { status: "needs_review", change: result.change });

    if (result.kind === "no_changes") {
      const done = this.patchRun(run.id, { status: "no_changes", finishedAt });
      await this.discard(run.id);

      return done;
    }

    const applied = this.patchRun(run.id, { status: "applied", change: result.change, finishedAt });
    await this.discard(run.id);

    try {
      await this.reloadIndex(
        result.change.files.flatMap((file) => [file.path, file.oldPath ?? file.path]),
      );
      await this.deps.queue.push();
    } catch (error) {
      console.error("Could not refresh or push after applying a run", error);
    }

    void worktree;

    return applied;
  }

  private async stopped(run: Run, worktree: string, attempt: Attempt | null): Promise<void> {
    if (attempt) this.keepAnswer(run, attempt);
    await this.release(run, worktree);
  }

  private async fail(run: Run, message: string): Promise<void> {
    const current = this.deps.store.getRun(run.id);

    if (current?.status !== "stopped")
      this.patchRun(run.id, { status: "failed", error: message, finishedAt: this.iso() });
    const worktree = this.deps.store.worktreeOf(run.id);

    if (worktree) await this.release(run, worktree);
  }

  /** Throws away what a run left behind; a continuation only drops its own edits and hands the change back to review. */
  private async release(run: Run, worktree: string): Promise<void> {
    if (run.continues === null) return this.discard(run.id);

    try {
      await this.resetWorktree(worktree);
      const earlier = this.deps.store.getRun(run.continues);

      if (earlier?.status === "superseded") this.patchRun(earlier.id, { status: "needs_review" });
    } catch (error) {
      console.error("Could not reset a worktree", error);
    }
  }

  private async resetForFallback(run: Run, worktree: string): Promise<void> {
    if (run.continues !== null) return this.resetWorktree(worktree);
    await this.discard(run.id);
    await this.deps.queue.addWorktree(worktree, branchOf(worktree));
    this.deps.store.setWorktree(run.id, worktree);
  }

  private resetWorktree(worktree: string): Promise<void> {
    this.assertOwned(worktree);

    return this.deps.queue.run("reset worktree", async () => {
      for (const args of [
        ["reset", "--hard"],
        ["clean", "-fdx"],
      ]) {
        const result = await git(worktree, args);

        if (result.code !== 0) throw new Error(`git ${args[0]} failed: ${result.stderr.trim()}`);
      }
    });
  }

  private assertOwned(worktree: string): void {
    if (dirname(resolve(worktree)) !== resolve(this.deps.worktreesDir))
      throw new Error("Not a run worktree");
  }

  /** Removes the run's worktree and branch; never throws, a leftover is cleaned at the next start. */
  private async discard(runId: string): Promise<void> {
    const worktree = this.deps.store.worktreeOf(runId);

    if (!worktree) return;

    try {
      this.assertOwned(worktree);
      await this.deps.queue.removeWorktree(worktree, branchOf(worktree));
      await rm(worktree, { recursive: true, force: true });
    } catch (error) {
      console.error("Could not remove a worktree", error);
    }

    this.deps.store.setWorktree(runId, null);
  }

  private async reloadIndex(paths?: string[]): Promise<void> {
    try {
      await this.deps.index.reload(paths);
    } catch (error) {
      console.error("Could not reload the index", error);
    }
  }

  private async recover(): Promise<void> {
    const { store } = this.deps;

    for (const run of store.runsWithStatus(["running", "landing"])) {
      this.patchRun(run.id, {
        status: "failed",
        error: "interrupted by a restart",
        finishedAt: this.iso(),
      });
      const worktree = store.worktreeOf(run.id);

      if (worktree && run.continues) await this.release(run, worktree);
      else if (worktree && run.change) {
        this.patchRun(run.id, { status: "needs_review", error: null });
      } else await this.discard(run.id);
    }

    for (const run of store.runsWithStatus(["needs_review"])) {
      const worktree = store.worktreeOf(run.id);

      if (worktree && (await exists(worktree))) continue;
      this.patchRun(run.id, {
        status: "failed",
        error: "its worktree is gone",
        finishedAt: this.iso(),
      });
      await this.discard(run.id);
    }

    const kept = new Set(
      store
        .runsWithStatus(["needs_review", "queued"])
        .flatMap((run) => store.worktreeOf(run.id) ?? [])
        .map((worktree) => basename(worktree)),
    );

    for (const entry of await listDirectory(this.deps.worktreesDir)) {
      if (kept.has(entry)) continue;
      const worktree = join(this.deps.worktreesDir, entry);

      try {
        await this.deps.queue.removeWorktree(worktree, `agent/${entry}`);
        await rm(worktree, { recursive: true, force: true });
      } catch (error) {
        console.error("Could not remove a stray worktree", error);
      }
    }
  }
}

function branchOf(worktree: string): string {
  return `agent/${basename(worktree)}`;
}

async function exists(path: string): Promise<boolean> {
  try {
    await stat(path);

    return true;
  } catch {
    return false;
  }
}

async function listDirectory(path: string): Promise<string[]> {
  try {
    return await readdir(path);
  } catch {
    return [];
  }
}

function openWithChecks(config: Config, index: VaultIndex, now: (() => Date) | undefined) {
  return (root: string) =>
    VaultIndex.open(root, {
      timezone: config.timezone,
      trustedSchema: index.schemaSource,
      checkRunner: createWorktreeCheckRunner(config.vaultPath),
      checkDebounceMs: 0,
      now,
    });
}
