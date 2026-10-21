import { createContext, useContext, useState, type ReactNode } from "react";

interface PrivateMode {
  isPrivate: boolean;
  setPrivate: (v: boolean) => void;
}

const PrivateModeContext = createContext<PrivateMode | null>(null);

export function PrivateModeProvider({ children }: { children: ReactNode }) {
  const [isPrivate, setPrivate] = useState(false);

  return (
    <PrivateModeContext.Provider value={{ isPrivate, setPrivate }}>
      {children}
    </PrivateModeContext.Provider>
  );
}

export function usePrivateMode(): PrivateMode {
  const context = useContext(PrivateModeContext);

  if (!context) {
    throw new Error("PrivateModeProvider is required");
  }

  return context;
}
