import type { ComponentProps } from "react";

import { Button } from "../ui/button.tsx";

export function ChatButton({
  primary = false,
  type = "button",
  ...props
}: ComponentProps<typeof Button> & { primary?: boolean }) {
  return <Button type={type} variant={primary ? "default" : "outline"} {...props} />;
}
