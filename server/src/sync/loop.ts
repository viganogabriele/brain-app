import type { GitQueue } from "../git/queue.ts";

const running = new WeakSet<GitQueue>();

export async function syncTick(queue: GitQueue): Promise<void> {
  if (running.has(queue)) return;
  running.add(queue);

  try {
    if (!queue.blocked) await queue.commitStray();
    const pulled = await queue.pull();

    if (pulled.ok && queue.status().ahead > 0) await queue.push();
  } finally {
    running.delete(queue);
  }
}

export function startSyncLoop(
  queue: GitQueue,
  options: { intervalMs?: number; onTick?: () => void } = {},
): () => void {
  let active = false;
  let stopped = false;

  const timer = setInterval(() => {
    if (active || stopped) return;
    active = true;
    void syncTick(queue)
      .then(() => {
        options.onTick?.();
      })
      .catch((error) => {
        console.error("Git sync tick failed", error);
      })
      .finally(() => {
        active = false;
      });
  }, options.intervalMs ?? 60_000);

  timer.unref();

  return () => {
    stopped = true;
    clearInterval(timer);
  };
}
