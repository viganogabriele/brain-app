import { createContext, useContext, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { toast } from "sonner";
import { ApiRequestError } from "./api.ts";

interface PrivateMode {
  isPrivate: boolean;
  pending: boolean;
  setPrivate: (v: boolean) => void;
}

export const VisibilityKeySchema = z.object({ private: z.boolean() });
const PrivateModeContext = createContext<PrivateMode | null>(null);

export function PrivateModeProvider({ children }: { children: ReactNode }) {
  const client = useQueryClient();
  const [isPrivate, commitPrivate] = useState(false);
  const [pending, setPending] = useState(false);
  const switching = useRef(false);

  async function changePrivate(value: boolean) {
    if (switching.current || value === isPrivate) return;
    switching.current = true;
    setPending(true);

    try {
      const queries = client
        .getQueryCache()
        .findAll({ type: "active" })
        .filter((query) => VisibilityKeySchema.safeParse(query.queryKey.at(-1)).success);

      const results = await Promise.allSettled(
        queries.map((query) =>
          client.fetchQuery({
            ...query.options,
            queryKey: [...query.queryKey.slice(0, -1), { private: value }],
          }),
        ),
      );

      for (const result of results) {
        if (
          result.status === "rejected" &&
          !(result.reason instanceof ApiRequestError && result.reason.status === 404)
        )
          throw new Error("Could not change visibility; try again");
      }

      commitPrivate(value);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not change visibility");
    } finally {
      switching.current = false;
      setPending(false);
    }
  }

  return (
    <PrivateModeContext.Provider
      value={{
        isPrivate,
        pending,
        setPrivate: (value) => {
          void changePrivate(value);
        },
      }}
    >
      {children}
    </PrivateModeContext.Provider>
  );
}

export function usePrivateMode(): PrivateMode {
  const context = useContext(PrivateModeContext);

  if (!context) throw new Error("PrivateModeProvider is required");

  return context;
}
