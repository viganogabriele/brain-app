import { Lock } from "lucide-react";

import { usePrivateMode } from "../../../lib/private-mode.tsx";
import { PullList } from "../../projects/my-pulls.tsx";
import { WidgetEmpty } from "./parts.tsx";
import { num, type WidgetProps } from "./types.ts";

/** Your open pull requests. They can name private repositories, so they follow that switch. */
export function PullsWidget({ options }: WidgetProps) {
  const { isPrivate } = usePrivateMode();

  if (!isPrivate)
    return (
      <WidgetEmpty icon={<Lock className="size-5" />}>
        Show private files to see your pull requests.
      </WidgetEmpty>
    );

  return <PullList limit={num(options.limit, 8)} />;
}
