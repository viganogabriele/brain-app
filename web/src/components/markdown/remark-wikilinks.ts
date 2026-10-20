import { parseWikilinks } from "@brain/shared";
import type { PhrasingContent, Root } from "mdast";
import { visit } from "unist-util-visit";

export const wikilinkPrefix = "#wikilink:";

export function remarkWikilinks() {
  return (tree: Root) => {
    visit(tree, "text", (node, index, parent) => {
      if (
        index === undefined ||
        !parent ||
        parent.type === "link" ||
        parent.type === "linkReference"
      ) {
        return undefined;
      }

      const links = parseWikilinks(node.value);
      const children: PhrasingContent[] = [];
      let end = 0;

      for (const link of links) {
        children.push({ type: "text", value: node.value.slice(end, link.index) });
        children.push({
          type: "link",
          url: `${wikilinkPrefix}${encodeURIComponent(link.target)}`,
          title: link.alias,
          children: [{ type: "text", value: link.alias ?? link.target }],
        });
        end = link.index + link.raw.length;
      }

      if (links.length === 0) {
        return undefined;
      }

      children.push({ type: "text", value: node.value.slice(end) });
      parent.children.splice(index, 1, ...children);

      return index + children.length;
    });
  };
}
