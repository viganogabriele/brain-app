import { createContext, useContext, useState, type ReactNode } from "react";

interface SearchDialogState {
  isOpen: boolean;
  open: () => void;
  close: () => void;
}

const SearchDialogContext = createContext<SearchDialogState | null>(null);

export function SearchDialogProvider({ children }: { children: ReactNode }) {
  const [isOpen, setOpen] = useState(false);

  return (
    <SearchDialogContext.Provider
      value={{ isOpen, open: () => setOpen(true), close: () => setOpen(false) }}
    >
      {children}
    </SearchDialogContext.Provider>
  );
}

export function useSearchDialog(): SearchDialogState {
  const context = useContext(SearchDialogContext);

  if (!context) {
    throw new Error("SearchDialogProvider is required");
  }

  return context;
}
