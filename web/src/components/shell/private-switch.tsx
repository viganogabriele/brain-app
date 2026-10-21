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
        variant={isPrivate ? "secondary" : "ghost"}
        size="icon"
        disabled={pending}
        aria-busy={pending}
        role="switch"
        aria-checked={isPrivate}
        aria-label="Show private files"
        onClick={() => setPrivate(!isPrivate)}
      >
        {isPrivate ? <Eye /> : <EyeOff />}
      </Button>
    </Hint>
  );
}
