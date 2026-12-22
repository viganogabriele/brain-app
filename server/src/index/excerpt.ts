import { parseWikilinks } from "@brain/shared";

const LENGTH = 200;

/** Only the start of a long page is read: an excerpt never needs more. */
const WINDOW = 4000;

/**
 * The first words of a page's body as one line of plain text: headings, code, tags and Markdown marks are
 * dropped, and a `[[link]]` reads as its alias or the title of the page it points to. The body must already
 * be privacy-filtered.
 */
export function excerptOf(body: string, titleOf: (target: string) => string | null): string {
  const start = body.slice(0, WINDOW).replace(/^(`{3,}|~{3,})[\s\S]*?(?:^\1|$(?![\s\S]))/gm, "");
  let text = "";
  let end = 0;

  for (const link of parseWikilinks(start)) {
    text += start.slice(end, link.index);
    text += link.alias ?? titleOf(link.target) ?? link.target;
    end = link.index + link.raw.length;
  }

  const plain = (text + start.slice(end))
    .replace(/^\s*#{1,6}\s.*$/gm, "")
    .replace(/^\s*\|.*\|\s*$/gm, "")
    .replace(/^\s*(?:[-*_]\s*){3,}$/gm, "")
    // A comment is written not to be read; one cut by the window has no end.
    .replace(/<!--[\s\S]*?(?:-->|$)/g, "")
    .replace(/<\/?[a-z][^>\n]*>/gi, "")
    .replace(/!?\[([^\]]*)\]\([^)\s]*\)/g, "$1")
    .replace(/^\s*(?:[-*+]|\d+[.)]|>)\s+/gm, "")
    .replace(/^\s*\[(?:[ xX]|![a-z]+)\]\s*/gm, "")
    .replace(/\*\*|__|`/g, "")
    .replace(/(^|[\s(])([*_])(\S(?:[^*_\n]*\S)?)\2(?=$|[\s.,;:!?)])/gm, "$1$3")
    .replace(/\s+/g, " ")
    .trim();

  if (plain.length <= LENGTH) return plain;
  const cut = plain.slice(0, LENGTH);

  return `${cut.slice(0, Math.max(cut.lastIndexOf(" "), LENGTH - 30)).trimEnd()}…`;
}
