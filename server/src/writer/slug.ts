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
