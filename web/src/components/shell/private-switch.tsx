import { LockKeyhole, LockKeyholeOpen } from "lucide-react";

import { usePrivateMode } from "../../lib/private-mode.tsx";
import { Switch } from "../ui/switch.tsx";

export function PrivateSwitch() {
  const { isPrivate, setPrivate } = usePrivateMode();

  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 px-3 text-sm">
      Show private
      <Switch checked={isPrivate} onCheckedChange={setPrivate} />
    </label>
  );
}

export function PrivateLock() {
  const { isPrivate, setPrivate } = usePrivateMode();

  return (
    <button
      type="button"
      className="flex min-h-11 min-w-11 items-center justify-center rounded-md hover:bg-muted"
      aria-label="Show private"
      aria-pressed={isPrivate}
      onClick={() => setPrivate(!isPrivate)}
    >
      {isPrivate ? <LockKeyholeOpen /> : <LockKeyhole />}
    </button>
  );
}
