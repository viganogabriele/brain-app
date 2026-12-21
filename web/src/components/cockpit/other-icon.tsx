import { Circle, type LucideIcon, type LucideProps } from "lucide-react";
import * as lucide from "lucide-react";

/** Every lucide icon by its export name (`GitBranch`), aliases included. */
const ICONS = new Map<string, LucideIcon>(
  Object.entries(lucide.icons).map(([name, icon]) => [name.toLowerCase(), icon]),
);

/** An icon by its file name: `git-branch` is `GitBranch`. Unknown names show a dot. */
export default function OtherIcon({ name, ...props }: { name: string } & LucideProps) {
  const Icon = ICONS.get(name.replaceAll("-", "")) ?? Circle;

  return <Icon {...props} />;
}
