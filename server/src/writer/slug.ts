import { randomBytes } from "node:crypto";

export function slugify(title: string): string {
  const slug = title
    .normalize("NFKD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");

  if (slug.length <= 80) {
    return slug;
  }

  const lastHyphen = slug.lastIndexOf("-", 80);

  return slug.slice(0, lastHyphen > 0 ? lastHyphen : 80);
}

/**
 * A file name for a caller who must not learn which names are taken. The suffix is there whether or not the
 * name is free, so it says nothing.
 */
export function withRandomSuffix(slug: string): string {
  return `${slug}-${randomBytes(3).toString("hex")}`;
}
