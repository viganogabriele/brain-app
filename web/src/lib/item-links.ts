import { linkKey, type ItemDetail } from "@brain/shared";

export function itemLinkResolver(item: ItemDetail) {
  return (target: string) => {
    const link = item.links.find(
      (entry) => entry.raw === target || linkKey(entry.target) === linkKey(target),
    );

    if (!link?.resolved) return null;

    return {
      path: link.resolved,
      title:
        item.linked.find((entry) => entry.item.path === link.resolved)?.item.title ??
        (link.resolved === item.path ? item.title : link.target),
    };
  };
}
