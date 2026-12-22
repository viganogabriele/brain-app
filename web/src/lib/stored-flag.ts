import { useState } from "react";

/** A yes/no preference kept on this device, such as a folded sidebar section. */
export function useStoredFlag(key: string, initial: boolean): [boolean, (value: boolean) => void] {
  const [value, setValue] = useState(() => {
    try {
      const stored = window.localStorage.getItem(key);

      return stored === null ? initial : stored === "1";
    } catch {
      return initial;
    }
  });

  return [
    value,
    (next) => {
      setValue(next);

      try {
        window.localStorage.setItem(key, next ? "1" : "0");
      } catch {
        // Storage can be blocked; the choice then lasts until the page is reloaded.
      }
    },
  ];
}
