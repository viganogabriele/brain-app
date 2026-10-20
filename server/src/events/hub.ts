import type { ServerEvent } from "@brain/shared";
import type { IndexChange, VaultIndex } from "../index/vault-index.ts";

export class EventHub {
  private readonly listeners = new Set<(event: ServerEvent) => void>();
  private readonly privacy = new WeakMap<ServerEvent, Set<string>>();
  subscribe(listener: (event: ServerEvent) => void): () => void {
    this.listeners.add(listener);

    return () => {
      this.listeners.delete(listener);
    };
  }
  publish(event: ServerEvent, changed?: IndexChange["changed"]): void {
    if (changed)
      this.privacy.set(
        event,
        new Set(changed.flatMap((change) => (change.private ? [change.path] : []))),
      );

    for (const listener of this.listeners) listener(event);
  }
  isPrivateChange(event: ServerEvent, path: string, index: VaultIndex): boolean {
    return this.privacy.get(event)?.has(path) ?? index.isPrivatePath(path);
  }
}

export function publishIndexChanges(index: VaultIndex, hub: EventHub): () => void {
  return index.onChange((change) =>
    hub.publish(
      { type: "index", version: change.version, changed: change.changed.map((file) => file.path) },
      change.changed,
    ),
  );
}
