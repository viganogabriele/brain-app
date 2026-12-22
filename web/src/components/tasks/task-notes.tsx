import { createLinkResolver, parseWikilinks } from "@brain/shared";
import { Link } from "@tanstack/react-router";
import { useMemo, type ReactNode } from "react";
import { useLinkTargets } from "../../lib/queries.ts";

const URL = /\bhttps?:\/\/[^\s<>"'`]+[^\s<>"'`.,;:!?)\]]/g;

/**
 * A task's notes as one line of text where `[[wikilinks]]` open their page and web addresses open in a
 * new tab. Unresolved links stay as their label.
 */
export function TaskNotes({ text }: { text: string }) {
  const targets = useLinkTargets();
  const line = text.split("\n").find((entry) => entry.trim()) ?? "";

  const resolve = useMemo(
    () => (targets.data ? createLinkResolver(targets.data, (node) => node.id) : () => null),
    [targets.data],
  );

  const parts: ReactNode[] = [];
  const marks: Array<{ index: number; length: number; node: ReactNode }> = [];

  for (const link of parseWikilinks(line)) {
    const node = resolve(link.target);
    const label = link.alias ?? (node ? node.title : link.target);

    marks.push({
      index: link.index,
      length: link.raw.length,
      node: node ? (
        <Link
          key={`w${link.index}`}
          to="/items/$"
          params={{ _splat: node.id }}
          data-task-note-link
          onClick={(event) => event.stopPropagation()}
        >
          {label}
        </Link>
      ) : (
        <span key={`w${link.index}`} data-task-note-missing>
          {label}
        </span>
      ),
    });
  }

  for (const match of line.matchAll(URL)) {
    if (marks.some((mark) => match.index >= mark.index && match.index < mark.index + mark.length))
      continue;
    const href = match[0];

    marks.push({
      index: match.index,
      length: href.length,
      node: (
        <a
          key={`u${match.index}`}
          href={href}
          target="_blank"
          rel="noreferrer noopener"
          data-task-note-link
          onClick={(event) => event.stopPropagation()}
        >
          {href.replace(/^https?:\/\/(www\.)?/, "").replace(/\/$/, "")}
        </a>
      ),
    });
  }

  let cursor = 0;

  for (const mark of marks.toSorted((a, b) => a.index - b.index)) {
    if (mark.index > cursor) parts.push(line.slice(cursor, mark.index));
    parts.push(mark.node);
    cursor = mark.index + mark.length;
  }

  parts.push(line.slice(cursor));

  return (
    <span data-task-row-notes data-tip={text}>
      {parts}
    </span>
  );
}
