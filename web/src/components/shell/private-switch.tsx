import { Eye, EyeOff, Lock } from "lucide-react";
import type { ReactNode } from "react";

import { formatCount } from "../../lib/format.ts";
import { usePrivateMode } from "../../lib/private-mode.tsx";
import { useMeta } from "../../lib/queries.ts";
import { Button } from "../ui/button.tsx";
import { Hint } from "../ui/hint.tsx";

/** The phone header's switch: one icon, in words while private files are on screen. */
export function PrivateSwitch() {
  const { isPrivate, setPrivate, pending } = usePrivateMode();
  const label = isPrivate ? "Hide private files" : "Show private files";

  return (
    <Hint text={label}>
      <Button
        variant={isPrivate ? "soft" : "ghost"}
        // While private files are on screen the switch says so in words, not only with its icon.
        size={isPrivate ? "xs" : "icon-sm"}
        disabled={pending}
        aria-busy={pending}
        role="switch"
        aria-checked={isPrivate}
        aria-label="Show private files"
        onClick={() => setPrivate(!isPrivate)}
      >
        {isPrivate ? <Eye /> : <EyeOff />}
        {isPrivate && <span>Private</span>}
      </Button>
    </Hint>
  );
}

/** The sidebar's switch: a row that says what is hidden, and how much. */
export function PrivateRow({ className }: { className: string }) {
  const { isPrivate, setPrivate, pending } = usePrivateMode();
  const hidden = useMeta().data?.hiddenCount ?? 0;

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isPrivate}
      aria-label="Show private files"
      aria-busy={pending}
      disabled={pending}
      data-private-row
      data-tip={isPrivate ? "Hide private files again" : "Show private files on this device"}
      onClick={() => setPrivate(!isPrivate)}
      className={className}
    >
      {isPrivate ? (
        <Eye aria-hidden="true" className="size-4 shrink-0 text-primary" />
      ) : (
        <EyeOff aria-hidden="true" className="size-4 shrink-0" />
      )}
      <span className="min-w-0 flex-1 truncate text-left">
        {isPrivate ? "Private shown" : "Private hidden"}
      </span>
      {!isPrivate && hidden > 0 && (
        <span className="text-xs tabular-nums text-muted-foreground">{formatCount(hidden)}</span>
      )}
    </button>
  );
}

/**
 * Says that privacy is why something is missing, with the way to see it. Shown wherever a page or a
 * widget would otherwise look empty for no reason.
 */
export function PrivateNotice({ children }: { children: ReactNode }) {
  const { isPrivate, setPrivate, pending } = usePrivateMode();

  if (isPrivate) return null;

  return (
    <p data-private-notice>
      <Lock aria-hidden="true" className="size-3.5 shrink-0" />
      <span>{children}</span>
      <button type="button" disabled={pending} onClick={() => setPrivate(true)}>
        Show private
      </button>
    </p>
  );
}

/** "12 private items are hidden", or nothing when the count is zero. */
export function HiddenItems({ count }: { count: number | undefined }) {
  return count ? (
    <PrivateNotice>
      {count === 1
        ? "1 private item is hidden."
        : `${formatCount(count)} private items are hidden.`}
    </PrivateNotice>
  ) : null;
}
