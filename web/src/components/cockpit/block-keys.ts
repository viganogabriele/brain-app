import type { DashboardBlock } from "@brain/shared";

export interface KeyedBlock {
  key: string;
  block: DashboardBlock;
}

function signature(block: DashboardBlock): string {
  return block.kind === "markdown"
    ? `md:${block.text.slice(0, 80)}`
    : `${block.type}:${block.title ?? ""}`;
}

/**
 * Gives every block a React key that follows the block itself rather than its position or title, so a
 * widget keeps its state when another one is removed, moved or duplicated, and when its own options change.
 *
 * A block keeps the key of: the same object in the previous list (local edits keep untouched blocks as
 * they are), else an unused previous block with the same type and title (a reload from the file), else the
 * unused previous block at the same position (its title was just edited). Anything else is new.
 */
export function reconcileKeys(
  previous: readonly KeyedBlock[],
  blocks: readonly DashboardBlock[],
  newKey: () => string,
): KeyedBlock[] {
  const byObject = new Map(previous.map((entry) => [entry.block, entry.key]));
  const used = new Set<string>();

  const keys: Array<string | undefined> = blocks.map((block) => {
    const key = byObject.get(block);

    if (key !== undefined && !used.has(key)) {
      used.add(key);

      return key;
    }

    return undefined;
  });

  const bySignature = new Map<string, string[]>();

  for (const entry of previous) {
    if (used.has(entry.key)) continue;
    const list = bySignature.get(signature(entry.block)) ?? [];
    list.push(entry.key);
    bySignature.set(signature(entry.block), list);
  }

  for (const [index, block] of blocks.entries()) {
    if (keys[index] !== undefined) continue;
    const key = bySignature.get(signature(block))?.find((candidate) => !used.has(candidate));

    if (key !== undefined) {
      used.add(key);
      keys[index] = key;
    }
  }

  return blocks.map((block, index) => {
    let key = keys[index];

    if (key === undefined) {
      const atPosition = previous[index]?.key;
      key = atPosition !== undefined && !used.has(atPosition) ? atPosition : newKey();
      used.add(key);
    }

    return { key, block };
  });
}
