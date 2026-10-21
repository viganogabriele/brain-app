import { usePrivateMode } from "../../lib/private-mode.tsx";
import { Switch } from "../ui/switch.tsx";

export function PrivateSwitch() {
  const { isPrivate, setPrivate } = usePrivateMode();

  return (
    <label className="flex min-h-11 cursor-pointer items-center justify-between gap-4 px-3 text-sm">
      <span>
        Include hidden items
        <span className="mt-1 block text-xs text-muted-foreground">
          Files marked private in your vault
        </span>
      </span>
      <Switch aria-label="Include hidden items" checked={isPrivate} onCheckedChange={setPrivate} />
    </label>
  );
}
