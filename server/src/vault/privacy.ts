import { PRIVATE_LINE } from "@brain/shared";

export function hasPrivateLines(text: string): boolean {
  return PRIVATE_LINE.test(text);
}

export function stripPrivateLines(text: string): string {
  return text.replace(/[^\n]*(?:\n|$)/g, (line) => (PRIVATE_LINE.test(line) ? "" : line));
}
