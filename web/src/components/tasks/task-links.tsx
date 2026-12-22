import "./tasks.css";
import { Link } from "@tanstack/react-router";
import { FileText, Link2 } from "lucide-react";
import { useState } from "react";
import { useLinkTargets } from "../../lib/queries.ts";
import { DocumentReader } from "../documents.tsx";

/** What a task is about, as small links: pages open, documents show in a side sheet. */
export function TaskLinks({ paths = [], except }: { paths?: string[]; except?: string }) {
  const shown = [...new Set(paths)].filter((path) => path !== except);

  return shown.length > 0 ? <Links paths={shown} /> : null;
}

function Links({ paths }: { paths: string[] }) {
  const targets = useLinkTargets();
  const [reading, setReading] = useState<string | null>(null);

  return (
    <>
      {paths.map((path) => {
        const title =
          targets.data?.find((node) => node.id === path)?.title ??
          (path.split("/").at(-1) ?? path).replace(/\.md$/, "");

        return path.startsWith("documents/") ? (
          <button
            type="button"
            key={path}
            data-task-link-chip
            data-tip={path}
            onClick={() => setReading(path)}
          >
            <FileText aria-hidden="true" />
            <span>{title}</span>
          </button>
        ) : (
          <Link
            key={path}
            to="/items/$"
            params={{ _splat: path }}
            data-task-link-chip
            data-tip={path}
          >
            <Link2 aria-hidden="true" />
            <span>{title}</span>
          </Link>
        );
      })}
      <DocumentReader path={reading} onClose={() => setReading(null)} />
    </>
  );
}
