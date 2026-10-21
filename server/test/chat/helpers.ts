import { access, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Message, Run, ServerEvent, Thread } from "@brain/shared";
import { setTimeout as delay } from "node:timers/promises";
import { ChatError, RunManager } from "../../src/chat/runner.ts";
import { openStore } from "../../src/chat/store.ts";
import type { ChatStore } from "../../src/chat/store.ts";
import { loadConfig } from "../../src/config.ts";
import type { Config } from "../../src/config.ts";
import { EventHub } from "../../src/events/hub.ts";
import { GitQueue } from "../../src/git/queue.ts";
import { createWorktreeCheckRunner } from "../../src/index/check-runner.ts";
import { VaultIndex } from "../../src/index/vault-index.ts";
import { createFakeProvider } from "../../src/agent/fake.ts";
import type { FakeStep } from "../../src/agent/fake.ts";
import type { AgentProvider, RunRequest } from "../../src/agent/provider.ts";
import { command } from "../git/repos.ts";
import { copyExampleVault } from "../helpers/example-vault.ts";

export const MACHINE = { name: "Vault Machine", email: "machine@example.test" };

export const START = "2026-10-20T12:00:00.000Z";

export interface Harness {
  root: string;
  dataDir: string;
  worktreesDir: string;
  config: Config;
  queue: TestQueue;
  store: ChatStore;
  hub: EventHub;
  index: VaultIndex;
  manager: RunManager;
  events: ServerEvent[];
  clock: { time: Date };
  cleanup: () => Promise<void>;
}

export interface HarnessOptions {
  providers: AgentProvider[];
  review?: "guarded" | "always";
  /** Reuse an existing store, for restart tests. */
  store?: ChatStore;
}

/** A queue that can pretend a sync conflict stopped the writes, and run code before git steps. */
export class TestQueue extends GitQueue {
  stopped = false;
  beforeRebase: (() => Promise<void>) | null = null;
  beforeFastForward: (() => Promise<void>) | null = null;
  pushes = 0;
  pulls = 0;

  override async pull(): ReturnType<GitQueue["pull"]> {
    this.pulls += 1;

    return super.pull();
  }

  override async push(): ReturnType<GitQueue["push"]> {
    this.pushes += 1;

    return super.push();
  }

  override get blocked(): boolean {
    return this.stopped;
  }

  override async commitAndRebaseWorktree(
    worktree: string,
    message: string,
  ): ReturnType<GitQueue["commitAndRebaseWorktree"]> {
    const hook = this.beforeRebase;
    this.beforeRebase = null;
    await hook?.();

    return super.commitAndRebaseWorktree(worktree, message);
  }

  override async fastForward(branch: string): Promise<string> {
    const hook = this.beforeFastForward;
    this.beforeFastForward = null;
    await hook?.();

    return super.fastForward(branch);
  }
}

export function testQueue(root: string): TestQueue {
  return new TestQueue({ root, author: MACHINE, remote: null });
}

export async function createHarness(options: HarnessOptions): Promise<Harness> {
  const vault = await copyExampleVault({ git: true });
  const dataDir = await mkdtemp(join(tmpdir(), "brain-data-"));

  const config = loadConfig({
    VAULT_PATH: vault.root,
    DATA_PATH: dataDir,
    TZ: "UTC",
    AGENT_PROVIDERS: options.providers.map((provider) => provider.name).join(","),
    AGENT_REVIEW: options.review ?? "guarded",
  });

  const queue = testQueue(vault.root);
  const store = options.store ?? openStore(":memory:");
  const hub = new EventHub();
  const events: ServerEvent[] = [];
  hub.subscribe((event) => events.push(event));
  const clock = { time: new Date(START) };
  const now = () => new Date(clock.time);
  const index = await VaultIndex.open(vault.root, { timezone: "UTC", checkDebounceMs: 0, now });
  await index.settled();
  const worktreesDir = join(dataDir, "worktrees");

  const manager = new RunManager({
    config,
    store,
    queue,
    index,
    hub,
    providers: new Map(options.providers.map((provider) => [provider.name, provider])),
    worktreesDir,
    now,
    openWorktreeIndex: (root) =>
      VaultIndex.open(root, {
        timezone: "UTC",
        checkDebounceMs: 0,
        now,
        trustedSchema: index.schemaSource,
        checkRunner: createWorktreeCheckRunner(vault.root),
      }),
  });

  await manager.start();

  return {
    root: vault.root,
    dataDir,
    worktreesDir,
    config,
    queue,
    store,
    hub,
    index,
    manager,
    events,
    clock,
    cleanup: async () => {
      await manager.idle();
      index.close();
      store.close();
      await vault.cleanup();
      await rm(dataDir, { recursive: true, force: true });
    },
  };
}

export function claude(steps: (request: RunRequest, call: number) => FakeStep[]): AgentProvider {
  return createFakeProvider(steps, "claude");
}

export function codex(steps: (request: RunRequest, call: number) => FakeStep[]): AgentProvider {
  return createFakeProvider(steps, "codex");
}

export function say(text: string): FakeStep {
  return { kind: "event", event: { type: "text", text } };
}

export const done: FakeStep = { kind: "event", event: { type: "done" } };

export function write(path: string, content: string): FakeStep {
  return { kind: "write", path, content };
}

export function newThread(h: Harness, title = ""): Thread {
  const thread: Thread = {
    id: `thread-${h.store.listThreads().length + 1}`,
    title,
    model: "default",
    pinnedProvider: null,
    pinnedUntil: null,
    createdAt: h.clock.time.toISOString(),
    updatedAt: h.clock.time.toISOString(),
  };

  h.store.createThread(thread);

  return thread;
}

/** Sends a message and waits until the queue is idle; returns the stored run. */
export async function ask(
  h: Harness,
  threadId: string,
  text: string,
  extra: { model?: "default" | "deep"; attachments?: string[] } = {},
): Promise<{ message: Message; run: Run }> {
  const sent = h.manager.send(threadId, { text, attachments: extra.attachments ?? [], ...extra });
  await h.manager.idle();
  const run = h.store.getRun(sent.run.id);

  if (!run) throw new Error("run vanished");

  return { message: sent.message, run };
}

export async function waitFor(check: () => boolean, timeoutMs = 5000): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  while (!check()) {
    if (Date.now() > deadline) throw new Error("timed out waiting for a condition");
    await delay(5);
  }
}

export async function exists(path: string): Promise<boolean> {
  try {
    await access(path);

    return true;
  } catch {
    return false;
  }
}

export function worktreePath(h: Harness, runId: string): string {
  return join(h.worktreesDir, runId);
}

export async function agentBranches(h: Harness): Promise<string[]> {
  return (await command(h.root, ["branch", "--list", "agent/*", "--format=%(refname:short)"]))
    .split("\n")
    .filter(Boolean);
}

export async function commitCount(h: Harness): Promise<number> {
  return Number((await command(h.root, ["rev-list", "--count", "HEAD"])).trim());
}

export async function head(h: Harness): Promise<string> {
  return (await command(h.root, ["rev-parse", "HEAD"])).trim();
}

export async function lastMessage(h: Harness): Promise<string> {
  const raw = await command(h.root, ["cat-file", "commit", "HEAD"]);

  return raw.slice(raw.indexOf("\n\n") + 2);
}

/** The clone is clean and has no agent worktree or branch left. */
export async function cleanClone(h: Harness): Promise<{
  status: string;
  worktrees: string[];
  branches: string[];
}> {
  const worktrees = (await command(h.root, ["worktree", "list", "--porcelain"]))
    .split("\n")
    .filter((line) => line.startsWith("worktree "));

  return {
    status: await command(h.root, ["status", "--porcelain=v1"]),
    worktrees: worktrees.slice(1),
    branches: await agentBranches(h),
  };
}

export async function readClone(h: Harness, path: string): Promise<string> {
  return readFile(join(h.root, path), "utf8");
}

export function runEvents(h: Harness): string[] {
  return h.events.flatMap((event) => {
    switch (event.type) {
      case "run":
        return [`run:${event.run.status}`];
      case "message":
        return [`message:${event.message.role}`];
      case "run-text":
        return ["run-text"];
      case "run-tool":
        return ["run-tool"];
      default:
        return [];
    }
  });
}

/** The `ChatError` a promise rejects with; fails the test when it resolves or throws something else. */
export async function rejection<T>(promise: Promise<T>): Promise<ChatError> {
  try {
    await promise;
  } catch (error) {
    if (error instanceof ChatError) return error;

    throw error;
  }

  throw new Error("expected the promise to reject");
}
