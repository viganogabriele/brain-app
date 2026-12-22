import { Checkbox } from "../ui/checkbox.tsx";
import { Link } from "@tanstack/react-router";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";

import { remarkWikilinks, wikilinkPrefix } from "./remark-wikilinks.ts";

export interface MarkdownProps {
  text: string;
  resolve: (target: string) => { path: string; title: string } | null;
  /** `inline` for running text (item bodies); `chip` for compact links. */
  links?: "inline" | "chip";
}

const linkClass = {
  inline:
    "rounded-sm text-primary underline decoration-primary/40 underline-offset-4 hover:decoration-primary focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
  chip: "inline-flex items-center rounded-md bg-muted px-1.5 text-primary underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none",
};

export function displayBody(body: string, title: string): string {
  const lines = body.split(/\r?\n/);
  const first = lines.findIndex((line) => line.trim() !== "");
  const heading = lines[first]?.match(/^# (.*)$/)?.[1];

  if (heading?.trim().toLowerCase() === title.trim().toLowerCase()) {
    lines.splice(first, 1);
  }

  return lines.join("\n");
}

function sameOriginImage(src: string | undefined): boolean {
  try {
    return Boolean(src && new URL(src, window.location.origin).origin === window.location.origin);
  } catch {
    return false;
  }
}

/** Null when a hand-written `#wikilink:` address is not valid percent-encoding. */
function decodeTarget(encoded: string): string | null {
  try {
    return decodeURIComponent(encoded);
  } catch {
    return null;
  }
}

export function Markdown({ text, resolve, links = "inline" }: MarkdownProps) {
  return (
    <div className="markdown-body min-w-0 break-words leading-relaxed [&_blockquote]:border-l-2 [&_blockquote]:pl-4 [&_h1]:my-4 [&_h1]:text-2xl [&_h2]:my-3 [&_h2]:text-xl [&_h3]:my-3 [&_h3]:font-semibold [&_li]:ml-5 [&_ol]:list-decimal [&_p]:my-3 [&_pre]:max-w-full [&_pre]:overflow-x-auto [&_pre]:rounded-md [&_pre]:bg-muted [&_pre]:p-4 [&_table]:block [&_table]:max-w-full [&_table]:overflow-x-auto [&_td]:border [&_td]:p-2 [&_th]:border [&_th]:p-2 [&_ul]:list-disc">
      <ReactMarkdown
        skipHtml
        remarkPlugins={[remarkGfm, remarkWikilinks]}
        components={{
          img({ src, alt }) {
            if (!sameOriginImage(src)) return <span>{alt || "External image blocked"}</span>;

            return <img src={src} alt={alt ?? ""} loading="lazy" />;
          },
          input({ checked }) {
            return <Checkbox checked={checked ?? false} disabled aria-label="Checklist item" />;
          },
          a({ href, title, children }) {
            if (!href?.startsWith(wikilinkPrefix)) {
              return (
                <a className="text-primary underline" href={href} aria-description={title}>
                  {children}
                </a>
              );
            }

            const encoded = href.slice(wikilinkPrefix.length);
            const target = decodeTarget(encoded);
            const item = target === null ? null : resolve(target);

            if (!item) {
              return (
                <span
                  className="text-destructive underline decoration-dotted"
                  aria-label="Unresolved link"
                >
                  {title ?? target ?? encoded}
                </span>
              );
            }

            return (
              <Link
                data-wiki
                className={linkClass[links]}
                to="/items/$"
                params={{ _splat: item.path }}
              >
                {title ?? item.title}
              </Link>
            );
          },
        }}
      >
        {text}
      </ReactMarkdown>
    </div>
  );
}
