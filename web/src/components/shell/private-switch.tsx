import { Eye, EyeOff } from "lucide-react";

import { usePrivateMode } from "../../lib/private-mode.tsx";
import { Button } from "../ui/button.tsx";
import { Hint } from "../ui/hint.tsx";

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
