import { Lock } from "lucide-react";

import { usePrivateMode } from "../../../lib/private-mode.tsx";
import { PullList } from "../../projects/my-pulls.tsx";
import { WidgetEmpty } from "./parts.tsx";

/** Your open pull requests. They can name private repositories, so they follow that switch. */
export function PullsWidget() {
  const { isPrivate } = usePrivateMode();

  if (!isPrivate)
    return (
      <WidgetEmpty icon={<Lock className="size-5" />}>
        Show private files to see your pull requests.
      </WidgetEmpty>
    );

  return <PullList />;
}
